//! サブスクリプション枠で動く AI CLI（現状は Claude Code のみ）をヘッドレス実行する。
//!
//! 利用者が自分でインストール・ログインした CLI 本体を、そのまま子プロセスとして起動する。
//! アプリは認証情報に一切触れない（Anthropic の利用規約上、トークンの収集・中継は禁止）。
//!
//! 設計上の要点:
//! - シェルを介さず引数配列で起動し、プロンプトは stdin、システムプロンプトは一時ファイルで渡す。
//!   コマンドライン長の上限（Windows は約32k文字）と引数インジェクションを避けるため。
//! - `--safe-mode` で利用者の CLAUDE.md・hooks・プラグイン・スキルを無効化する。
//!   これを外すと、利用者の Claude Code 設定（出力スタイル等）が小説本文に混入する。
//! - `--bare` は使わない。OAuth を読まず API キー専用になり、サブスク枠で動かなくなるため。
//! - 標準出力の stream-json は1行ずつそのままフロントへ流し、解釈はフロント側で行う。

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

/// 実行中リクエストの中断用送信口。キーはフロントが発行する requestId。
#[derive(Default)]
pub struct CliProcesses(Mutex<HashMap<String, oneshot::Sender<()>>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliGenerateArgs {
    request_id: String,
    /// 起動する CLI。許可リスト外は拒否する
    cli: String,
    model: String,
    system_prompt: String,
    prompt: String,
    timeout_ms: u64,
    /// 出力トークン上限。Claude Code は環境変数 CLAUDE_CODE_MAX_OUTPUT_TOKENS で受け取る
    max_output_tokens: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliExit {
    exit_code: Option<i32>,
    stderr: String,
}

/// stderr はエラー表示用。巨大な出力でメモリを食わないよう先頭だけ保持する
const STDERR_LIMIT: usize = 8 * 1024;

/// 子プロセスが利用者の作業フォルダの CLAUDE.md 等を拾わないよう、専用の空フォルダで起動する
fn work_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("ai-story-builder-cli");
    std::fs::create_dir_all(&dir).map_err(|e| format!("作業フォルダを作成できません: {e}"))?;
    Ok(dir)
}

/// requestId をファイル名に使うため、英数字とハイフン以外を含むものは拒否する
fn is_safe_request_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn build_claude_command(args: &CliGenerateArgs, dir: &PathBuf, system_prompt_file: &PathBuf) -> Command {
    let mut cmd = Command::new("claude");
    cmd.args([
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--safe-mode",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--tools",
        "",
        "--model",
        &args.model,
    ]);
    cmd.arg("--system-prompt-file").arg(system_prompt_file);
    cmd.current_dir(dir);
    // API キーが環境にあると CLI はそちらを優先し、サブスクではなく従量課金になる
    cmd.env_remove("ANTHROPIC_API_KEY");
    cmd.env_remove("ANTHROPIC_AUTH_TOKEN");
    // Claude Code の中から起動された場合（開発時の tauri dev など）に入れ子扱いされないよう外す
    cmd.env_remove("CLAUDECODE");
    cmd.env_remove("CLAUDE_CODE_ENTRYPOINT");
    if let Some(max) = args.max_output_tokens {
        cmd.env("CLAUDE_CODE_MAX_OUTPUT_TOKENS", max.to_string());
    }
    cmd
}

#[tauri::command]
pub async fn cli_generate(
    state: State<'_, CliProcesses>,
    args: CliGenerateArgs,
    on_event: Channel<String>,
) -> Result<CliExit, String> {
    if !is_safe_request_id(&args.request_id) {
        return Err("不正なリクエストIDです".into());
    }
    if args.cli != "claude" {
        return Err(format!("未対応のCLIです: {}", args.cli));
    }

    let dir = work_dir()?;
    let system_prompt_file = dir.join(format!("{}.system.txt", args.request_id));
    std::fs::write(&system_prompt_file, &args.system_prompt)
        .map_err(|e| format!("システムプロンプトを書き出せません: {e}"))?;

    let (cancel_tx, cancel_rx) = oneshot::channel();
    state.0.lock().unwrap().insert(args.request_id.clone(), cancel_tx);

    // フロント側が閉じていても子プロセスは最後まで読み切って正常終了させるため、送信失敗は無視する
    let result = run_claude(&args, &dir, &system_prompt_file, cancel_rx, |line| {
        let _ = on_event.send(line);
    })
    .await;

    let _ = std::fs::remove_file(&system_prompt_file);
    state.0.lock().unwrap().remove(&args.request_id);
    result
}

/// CLI を起動し、標準出力を1行ずつ on_line へ渡す。Tauri の State/Channel に依存させないのは実機テストのため
async fn run_claude(
    args: &CliGenerateArgs,
    dir: &PathBuf,
    system_prompt_file: &PathBuf,
    mut cancel_rx: oneshot::Receiver<()>,
    mut on_line: impl FnMut(String),
) -> Result<CliExit, String> {
    let mut cmd = build_claude_command(args, dir, system_prompt_file);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // GUI アプリから起動するとコンソール窓が一瞬開くのを防ぐ（CREATE_NO_WINDOW）
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "claude コマンドが見つかりません。Claude Code をインストールし、ターミナルで claude を実行してログインしてください".to_string()
        } else {
            format!("claude を起動できません: {e}")
        }
    })?;

    // stdin を閉じるまで CLI は入力待ちのままなので、書き終えたら必ず drop する
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(args.prompt.as_bytes())
            .await
            .map_err(|e| format!("プロンプトを送れません: {e}"))?;
        drop(stdin);
    }

    let stderr_task = child.stderr.take().map(|stderr| {
        tokio::spawn(async move {
            let mut buf = Vec::new();
            let _ = stderr.take(STDERR_LIMIT as u64).read_to_end(&mut buf).await;
            String::from_utf8_lossy(&buf).into_owned()
        })
    });

    let stdout = child.stdout.take().ok_or("標準出力を取得できません")?;
    let mut lines = BufReader::new(stdout).lines();
    let deadline = tokio::time::sleep(Duration::from_millis(args.timeout_ms.max(1)));
    tokio::pin!(deadline);

    loop {
        tokio::select! {
            line = lines.next_line() => match line {
                Ok(Some(line)) => {
                    if !line.trim().is_empty() {
                        on_line(line);
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = child.kill().await;
                    return Err(format!("CLIの出力を読めません: {e}"));
                }
            },
            _ = &mut cancel_rx => {
                let _ = child.kill().await;
                return Err("cancelled".into());
            }
            _ = &mut deadline => {
                let _ = child.kill().await;
                return Err("timeout".into());
            }
        }
    }

    let status = child.wait().await.map_err(|e| format!("CLIの終了を待てません: {e}"))?;
    let stderr = match stderr_task {
        Some(task) => task.await.unwrap_or_default(),
        None => String::new(),
    };
    Ok(CliExit { exit_code: status.code(), stderr })
}

#[tauri::command]
pub fn cli_cancel(state: State<'_, CliProcesses>, request_id: String) {
    if let Some(tx) = state.0.lock().unwrap().remove(&request_id) {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_id_rejects_path_characters() {
        assert!(is_safe_request_id("0f8e-4a1b"));
        assert!(!is_safe_request_id(""));
        assert!(!is_safe_request_id("../evil"));
        assert!(!is_safe_request_id("a b"));
    }

    /// 実際に claude を起動する。サブスクの利用枠を消費するため既定では走らせない。
    /// 手動確認: cargo test --lib cli_provider -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn spawns_real_claude_and_streams_result() {
        let args = CliGenerateArgs {
            request_id: "manual-test".into(),
            cli: "claude".into(),
            model: "claude-haiku-4-5-20251001".into(),
            system_prompt: "あなたは必ず語尾に「にゃ」を付けます。".into(),
            prompt: "こんにちは、と一言だけ返して".into(),
            timeout_ms: 120_000,
            max_output_tokens: Some(2000),
        };
        let dir = work_dir().unwrap();
        let sp = dir.join("manual-test.system.txt");
        std::fs::write(&sp, &args.system_prompt).unwrap();
        let (_tx, rx) = oneshot::channel();
        let mut lines = Vec::new();
        let exit = run_claude(&args, &dir, &sp, rx, |l| lines.push(l)).await;
        let _ = std::fs::remove_file(&sp);

        let exit = exit.expect("起動に失敗");
        let result = lines
            .iter()
            .find(|l| l.contains("\"type\":\"result\""))
            .unwrap_or_else(|| panic!("result 行がない。stderr: {}", exit.stderr));
        println!("{result}");
        assert!(result.contains("\"is_error\":false"));
        assert!(lines.iter().any(|l| l.contains("text_delta")));
    }
}
