//! サブスクリプション枠で動く AI CLI（Claude Code と Antigravity CLI）をヘッドレス実行する。
//!
//! 利用者が自分でインストール・ログインした CLI 本体を、そのまま子プロセスとして起動する。
//! アプリは認証情報に一切触れない（Anthropic・Google とも、トークンを公式の CLI の外で使うことを禁止している）。
//!
//! Antigravity CLI（agy）について:
//! - Google の Antigravity 追加利用規約の第6条は、改変しない CLI をヘッドレスで使うこと、
//!   他のツールから呼び出すことを認めている。OAuth トークンの流用、CLI の改変、
//!   複数人での利用枠の共有は禁止。アプリは agy を改変せず、そのまま起動するだけにする。
//! - システムプロンプトを渡す手段が無いため、ユーザーメッセージの先頭に入れる。
//! - プロンプトは `--input-format stream-json` で stdin から1行の user イベントとして渡す
//!   （公式に文書化された stdin の渡し方。コマンドライン長の上限も避けられる）。`-p` は付けない。
//!
//! 設計上の要点:
//! - シェルを介さず引数配列で起動し、プロンプトは stdin、システムプロンプトは一時ファイルで渡す。
//!   コマンドライン長の上限（Windows は約32k文字）と引数インジェクションを避けるため。
//! - `--safe-mode` で利用者の CLAUDE.md・hooks・プラグイン・スキルを無効化する。
//!   これを外すと、利用者の Claude Code 設定（出力スタイル等）が小説本文に混入する。
//! - `--bare` は使わない。OAuth を読まず API キー専用になり、サブスク枠で動かなくなるため。
//! - 標準出力の stream-json は1行ずつそのままフロントへ流し、解釈はフロント側で行う。

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

use crate::cancel_registry::CancelRegistry;

/// 実行中リクエストの中断口
#[derive(Default)]
pub struct CliProcesses(CancelRegistry);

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
    /// 出力トークン上限。Claude Code は環境変数 CLAUDE_CODE_MAX_OUTPUT_TOKENS で受け取る。agy には指定手段が無い
    max_output_tokens: Option<u32>,
}

/// 起動を許す CLI。フロントから来た名前はこの列挙に変換できたものだけを使う
#[derive(Clone, Copy, Debug, PartialEq)]
enum Cli {
    Claude,
    Agy,
}

impl Cli {
    fn parse(name: &str) -> Option<Self> {
        match name {
            "claude" => Some(Cli::Claude),
            "agy" => Some(Cli::Agy),
            _ => None,
        }
    }

    fn program(self) -> &'static str {
        match self {
            Cli::Claude => "claude",
            Cli::Agy => "agy",
        }
    }

    fn not_found_message(self) -> &'static str {
        match self {
            Cli::Claude => CLAUDE_NOT_FOUND,
            Cli::Agy => AGY_NOT_FOUND,
        }
    }
}

/// agy でモデルを指定しない（agy 側の既定のモデルを使う）ときのモデル名
const AGY_DEFAULT_MODEL: &str = "auto";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliExit {
    exit_code: Option<i32>,
    stderr: String,
}

/// stderr はエラー表示用。巨大な出力でメモリを食わないよう先頭だけ保持する
const STDERR_LIMIT: usize = 8 * 1024;
/// 子プロセスの終了後、stderr の読み取りを待つ上限（孫プロセスがパイプを握ったままの場合に備える）
const STDERR_DRAIN_TIMEOUT: Duration = Duration::from_secs(2);
/// 作業フォルダに残ったシステムプロンプトをこれより古ければ消す（強制終了で消し損ねた分）
const STALE_PROMPT_AGE: Duration = Duration::from_secs(24 * 60 * 60);

/// 子プロセスが利用者の作業フォルダの CLAUDE.md 等を拾わないよう、専用の空フォルダで起動する
fn work_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("ai-story-builder-cli");
    std::fs::create_dir_all(&dir).map_err(|e| format!("作業フォルダを作成できません: {e}"))?;
    Ok(dir)
}

/// アプリが強制終了すると、本文を含むシステムプロンプトのファイルが残る。起動時に古いものを消す
pub fn remove_stale_prompt_files() {
    let Ok(dir) = work_dir() else { return };
    let Ok(entries) = std::fs::read_dir(&dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_prompt = path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.ends_with(".system.txt"));
        let is_stale = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > STALE_PROMPT_AGE);
        if is_prompt && is_stale {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// requestId をファイル名に使うため、英数字とハイフン以外を含むものは拒否する
fn is_safe_request_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// モデル名は CLI の引数になる。先頭の `-` で別のオプションとして読まれないよう、形を制限する
fn is_safe_model(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 128
        && !model.starts_with('-')
        && model.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '[' | ']'))
}

/// 公式インストーラー（ネイティブ版）の既定の置き場所。
/// インストール直後は、起動中のアプリが持つ PATH に反映されていないため、ここも探す
fn native_install_path(cli: Cli) -> Option<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
    let exe = if cfg!(windows) { format!("{}.exe", cli.program()) } else { cli.program().to_string() };
    let path = PathBuf::from(home).join(".local").join("bin").join(exe);
    path.is_file().then_some(path)
}

fn build_claude_command(program: impl Into<OsString>, args: &CliGenerateArgs, dir: &Path, system_prompt_file: &Path) -> Command {
    let mut cmd = Command::new(program.into());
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

/// agy の起動引数。プロンプトは stdin の stream-json で渡す。
/// `-p` は付けない。`-p` は直後の引数をプロンプトとして取り、stream 入力と併用すると
/// 「コマンドライン上のプロンプトは無視される」エラーで止まる（実機で確認）。
/// 公式の Headless mode の例も `agy --input-format stream-json --output-format stream-json` だけで起動している。
/// stdin を閉じるとセッションが終わり、agy は終了する
fn build_agy_command(program: impl Into<OsString>, model: &str, dir: &Path) -> Command {
    let mut cmd = Command::new(program.into());
    cmd.args([
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--disable-slash-commands",
        // 小説の生成にファイル操作やコマンド実行は要らない。万一ツールを使おうとしても端末の外へ出さない
        "--sandbox",
    ]);
    if model != AGY_DEFAULT_MODEL {
        cmd.args(["--model", model]);
    }
    cmd.current_dir(dir);
    // API キーや ADC が環境にあると、サブスク枠ではなく従量課金の経路で動くことがある
    cmd.env_remove("GEMINI_API_KEY");
    cmd.env_remove("GOOGLE_API_KEY");
    cmd.env_remove("AGY_ADC_AUTH");
    cmd
}

/// agy の stdin へ送る1行。システムプロンプトを渡す手段が無いため、指示として本文の前に置く
fn agy_input(system_prompt: &str, prompt: &str) -> Vec<u8> {
    let content = if system_prompt.trim().is_empty() {
        prompt.to_string()
    } else {
        format!("<instructions>\n{system_prompt}\n</instructions>\n\n{prompt}")
    };
    let event = serde_json::json!({ "event": "user", "message": { "content": content } });
    let mut line = event.to_string().into_bytes();
    line.push(b'\n');
    line
}

const AGY_NOT_FOUND: &str = "agy コマンドが見つかりません。Antigravity CLI を公式の手順でインストールし、ターミナルで agy を実行して Google アカウントでログインしてください。インストール直後の場合は、このアプリを再起動してください";

const CLAUDE_NOT_FOUND: &str = "claude コマンドが見つかりません。Claude Code を公式インストーラー（ネイティブ版）でインストールし、ターミナルで claude を実行してログインしてください。npm でインストールした Claude Code には対応していません。インストール直後の場合は、このアプリを再起動してください";

#[tauri::command]
pub async fn cli_generate(
    state: State<'_, CliProcesses>,
    args: CliGenerateArgs,
    on_event: Channel<String>,
) -> Result<CliExit, String> {
    if !is_safe_request_id(&args.request_id) {
        return Err("不正なリクエストIDです".into());
    }
    let Some(cli) = Cli::parse(&args.cli) else {
        return Err(format!("未対応のCLIです: {}", args.cli));
    };
    if !is_safe_model(&args.model) {
        return Err(format!("不正なモデル名です: {}", args.model));
    }

    // 中断口はファイルの書き出しより先に登録し、その間に届いた中断も拾えるようにする
    let cancel_rx = state.0.register(&args.request_id);
    let result = generate(cli, &args, cancel_rx, |line| {
        // フロント側が閉じていても子プロセスは最後まで読み切って正常終了させるため、送信失敗は無視する
        let _ = on_event.send(line);
    })
    .await;
    state.0.unregister(&args.request_id);
    result
}

async fn generate(
    cli: Cli,
    args: &CliGenerateArgs,
    mut cancel_rx: oneshot::Receiver<()>,
    mut on_line: impl FnMut(String),
) -> Result<CliExit, String> {
    let dir = work_dir()?;
    if cli == Cli::Agy {
        let input = agy_input(&args.system_prompt, &args.prompt);
        let mut cmd = build_agy_command(cli.program(), &args.model, &dir);
        let mut result = run_child(&mut cmd, &input, args.timeout_ms, &mut cancel_rx, &mut on_line).await;
        if matches!(result, Err(RunError::NotFound)) {
            if let Some(path) = native_install_path(cli) {
                let mut cmd = build_agy_command(path, &args.model, &dir);
                result = run_child(&mut cmd, &input, args.timeout_ms, &mut cancel_rx, &mut on_line).await;
            }
        }
        return result.map_err(|e| match e {
            RunError::NotFound => cli.not_found_message().to_string(),
            RunError::Failed(message) => message,
        });
    }

    let system_prompt_file = dir.join(format!("{}.system.txt", args.request_id));
    std::fs::write(&system_prompt_file, &args.system_prompt)
        .map_err(|e| format!("システムプロンプトを書き出せません: {e}"))?;

    let input = args.prompt.as_bytes();
    let mut cmd = build_claude_command("claude", args, &dir, &system_prompt_file);
    let mut result = run_child(&mut cmd, input, args.timeout_ms, &mut cancel_rx, &mut on_line).await;
    if matches!(result, Err(RunError::NotFound)) {
        if let Some(path) = native_install_path(cli) {
            let mut cmd = build_claude_command(path, args, &dir, &system_prompt_file);
            result = run_child(&mut cmd, input, args.timeout_ms, &mut cancel_rx, &mut on_line).await;
        }
    }

    let _ = std::fs::remove_file(&system_prompt_file);
    result.map_err(|e| match e {
        RunError::NotFound => cli.not_found_message().to_string(),
        RunError::Failed(message) => message,
    })
}

#[derive(Debug, PartialEq)]
enum RunError {
    /// 実行ファイルが見つからない（別の場所を探して起動し直せる）
    NotFound,
    Failed(String),
}

impl From<String> for RunError {
    fn from(message: String) -> Self {
        RunError::Failed(message)
    }
}

/// 末尾まで読み続け、先頭 STDERR_LIMIT バイトだけを残す。
/// 途中で読むのをやめるとパイプが閉じ、それ以上書く子プロセスが EPIPE で落ちるため、残りは読み捨てる
async fn drain_head(mut reader: impl AsyncRead + Unpin) -> String {
    let mut kept = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        match reader.read(&mut chunk).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let room = STDERR_LIMIT.saturating_sub(kept.len());
                kept.extend_from_slice(&chunk[..n.min(room)]);
            }
        }
    }
    String::from_utf8_lossy(&kept).into_owned()
}

/// 子プロセスを起動し、input を標準入力へ送り、標準出力を1行ずつ on_line へ渡す。
/// Tauri の State/Channel に依存させないのはテストのため
async fn run_child(
    cmd: &mut Command,
    input: &[u8],
    timeout_ms: u64,
    cancel_rx: &mut oneshot::Receiver<()>,
    on_line: &mut impl FnMut(String),
) -> Result<CliExit, RunError> {
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // GUI アプリから起動するとコンソール窓が一瞬開くのを防ぐ（CREATE_NO_WINDOW）
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            RunError::NotFound
        } else {
            RunError::Failed(format!("CLI を起動できません: {e}"))
        }
    })?;

    // stderr は stdin へ書く前から読み始める。入力を読む前に大量の警告を出す CLI でも詰まらないようにするため
    let stderr_task = child.stderr.take().map(|stderr| tokio::spawn(drain_head(stderr)));

    // stdin への書き込みは別タスクで行い、中断とタイムアウトの監視を妨げない。
    // 書き終えたら必ず閉じる（閉じるまで CLI は入力待ちのまま）。
    // CLI が入力を読まずに終了すると書き込みは失敗するが、その理由は stderr と終了コードで伝える
    let stdin_task = child.stdin.take().map(|mut stdin| {
        let input = input.to_vec();
        tokio::spawn(async move {
            let result = stdin.write_all(&input).await;
            drop(stdin);
            result
        })
    });

    let stdout = child.stdout.take().ok_or_else(|| "標準出力を取得できません".to_string())?;
    let mut lines = BufReader::new(stdout).lines();
    let deadline = tokio::time::sleep(Duration::from_millis(timeout_ms.max(1)));
    tokio::pin!(deadline);

    let stop = |stdin_task: &Option<tokio::task::JoinHandle<std::io::Result<()>>>| {
        if let Some(task) = stdin_task {
            task.abort();
        }
    };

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
                    stop(&stdin_task);
                    let _ = child.kill().await;
                    return Err(format!("CLIの出力を読めません: {e}").into());
                }
            },
            _ = &mut *cancel_rx => {
                stop(&stdin_task);
                let _ = child.kill().await;
                return Err("cancelled".to_string().into());
            }
            _ = &mut deadline => {
                stop(&stdin_task);
                let _ = child.kill().await;
                return Err("timeout".to_string().into());
            }
        }
    }

    let status = tokio::select! {
        status = child.wait() => status.map_err(|e| format!("CLIの終了を待てません: {e}"))?,
        _ = &mut *cancel_rx => {
            stop(&stdin_task);
            let _ = child.kill().await;
            return Err("cancelled".to_string().into());
        }
        _ = &mut deadline => {
            stop(&stdin_task);
            let _ = child.kill().await;
            return Err("timeout".to_string().into());
        }
    };

    let mut stderr = match stderr_task {
        Some(task) => tokio::time::timeout(STDERR_DRAIN_TIMEOUT, task).await.ok().and_then(|r| r.ok()).unwrap_or_default(),
        None => String::new(),
    };
    // 子プロセスは終わっているので書き込みもすぐ終わるはずだが、孫プロセスが標準入力を握ったままの場合に備えて待ちを区切る
    let stdin_error = match stdin_task {
        Some(mut task) => match tokio::time::timeout(STDERR_DRAIN_TIMEOUT, &mut task).await {
            Ok(joined) => joined.ok().and_then(|r| r.err()),
            Err(_) => {
                task.abort();
                None
            }
        },
        None => None,
    };
    if let Some(e) = stdin_error {
        if stderr.trim().is_empty() {
            stderr = format!("プロンプトを送れません: {e}");
        }
    }
    Ok(CliExit { exit_code: status.code(), stderr })
}

/// 補助コマンド（モデル一覧・利用状況）の待ち時間の上限
const AUX_TIMEOUT_MS: u64 = 30_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAuxOutput {
    stdout: String,
    exit_code: Option<i32>,
    stderr: String,
}

/// agy の補助コマンドを実行して標準出力をそのまま返す。解釈はフロント側で行う。
/// kind は "models"（agy models）か "usage"（agy usage --json）だけを受け付ける
#[tauri::command]
pub async fn cli_aux(cli: String, kind: String) -> Result<CliAuxOutput, String> {
    if Cli::parse(&cli) != Some(Cli::Agy) {
        return Err(format!("未対応のCLIです: {cli}"));
    }
    let sub: &[&str] = match kind.as_str() {
        "models" => &["models"],
        "usage" => &["usage", "--json"],
        _ => return Err(format!("未対応の操作です: {kind}")),
    };
    let dir = work_dir()?;
    let build = |program: OsString| {
        let mut cmd = Command::new(program);
        cmd.args(sub).current_dir(&dir);
        cmd
    };
    let run = |mut cmd: Command| async move {
        let (_tx, mut rx) = oneshot::channel();
        let mut lines = Vec::new();
        let result = run_child(&mut cmd, b"", AUX_TIMEOUT_MS, &mut rx, &mut |l| lines.push(l)).await;
        result.map(|exit| (exit, lines))
    };
    let mut result = run(build(Cli::Agy.program().into())).await;
    if matches!(result, Err(RunError::NotFound)) {
        if let Some(path) = native_install_path(Cli::Agy) {
            result = run(build(path.into())).await;
        }
    }
    match result {
        Ok((exit, lines)) => Ok(CliAuxOutput { stdout: lines.join("\n"), exit_code: exit.exit_code, stderr: exit.stderr }),
        Err(RunError::NotFound) => Err(AGY_NOT_FOUND.to_string()),
        Err(RunError::Failed(message)) => Err(message),
    }
}

#[tauri::command]
pub fn cli_cancel(state: State<'_, CliProcesses>, request_id: String) {
    state.0.cancel(&request_id);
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

    #[test]
    fn model_rejects_option_like_and_shell_characters() {
        assert!(is_safe_model("claude-sonnet-5"));
        assert!(is_safe_model("claude-opus-5-5[1m]"));
        assert!(is_safe_model("claude-haiku-4-5-20251001"));
        assert!(!is_safe_model(""));
        assert!(!is_safe_model("--dangerously-skip-permissions"));
        assert!(!is_safe_model("a&b"));
        assert!(!is_safe_model("a b"));
        assert!(!is_safe_model("a\"b"));
    }

    #[test]
    fn only_known_clis_are_accepted() {
        assert_eq!(Cli::parse("claude"), Some(Cli::Claude));
        assert_eq!(Cli::parse("agy"), Some(Cli::Agy));
        assert_eq!(Cli::parse("sh"), None);
        assert_eq!(Cli::parse("agy "), None);
    }

    #[test]
    fn agy_input_is_one_json_line_with_instructions_first() {
        let line = agy_input("あなたは作家です", "続きを書いて\n\"引用\"");
        assert_eq!(line.last(), Some(&b'\n'));
        let text = std::str::from_utf8(&line[..line.len() - 1]).unwrap();
        assert!(!text.contains('\n'), "1行に収まっていない: {text}");
        let value: serde_json::Value = serde_json::from_str(text).unwrap();
        assert_eq!(value["event"], "user");
        let content = value["message"]["content"].as_str().unwrap();
        assert!(content.starts_with("<instructions>\nあなたは作家です\n</instructions>"));
        assert!(content.ends_with("続きを書いて\n\"引用\""));
        // システムプロンプトが空なら本文だけを送る
        let plain = agy_input("  ", "本文");
        let value: serde_json::Value = serde_json::from_slice(&plain[..plain.len() - 1]).unwrap();
        assert_eq!(value["message"]["content"], "本文");
    }

    #[test]
    fn agy_command_omits_model_for_default_and_passes_it_otherwise() {
        let dir = std::env::temp_dir();
        let args_of = |cmd: &Command| cmd.as_std().get_args().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
        let default = args_of(&build_agy_command("agy", AGY_DEFAULT_MODEL, &dir));
        assert!(!default.contains(&"--model".to_string()));
        assert!(default.windows(2).any(|w| w == ["--input-format", "stream-json"]));
        // -p やプロンプトになる位置引数があると、stream 入力と併用できないエラーで止まる
        assert!(!default.iter().any(|a| a == "-p" || a == "--print" || a == "--prompt"), "-p がある: {default:?}");
        assert!(default.iter().all(|a| a.starts_with("--") || a == "stream-json"), "位置引数がある: {default:?}");
        let chosen = args_of(&build_agy_command("agy", "gemini-3.8-flash", &dir));
        assert!(chosen.windows(2).any(|w| w == ["--model", "gemini-3.8-flash"]));
    }

    /// OS 標準のシェルでスクリプトを動かすコマンド（CLI の代役）
    fn script(unix: &str, windows: &str) -> Command {
        if cfg!(windows) {
            let mut cmd = Command::new("powershell");
            cmd.args(["-NoProfile", "-NonInteractive", "-Command", windows]);
            cmd
        } else {
            let mut cmd = Command::new("sh");
            cmd.args(["-c", unix]);
            cmd
        }
    }

    /// パイプの容量を確実に超える入力
    fn big_input() -> Vec<u8> {
        vec![b'x'; 4 * 1024 * 1024]
    }

    #[tokio::test]
    async fn timeout_works_even_if_child_never_reads_stdin() {
        let mut cmd = script("sleep 30", "Start-Sleep -Seconds 30");
        let (_tx, mut rx) = oneshot::channel();
        let started = std::time::Instant::now();
        let result = run_child(&mut cmd, &big_input(), 3000, &mut rx, &mut |_| {}).await;
        assert_eq!(result.err(), Some(RunError::Failed("timeout".into())));
        assert!(started.elapsed() < Duration::from_secs(15));
    }

    #[tokio::test]
    async fn cancel_works_even_if_child_never_reads_stdin() {
        let mut cmd = script("sleep 30", "Start-Sleep -Seconds 30");
        let (tx, mut rx) = oneshot::channel();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(1500)).await;
            let _ = tx.send(());
        });
        let started = std::time::Instant::now();
        let result = run_child(&mut cmd, &big_input(), 60_000, &mut rx, &mut |_| {}).await;
        assert_eq!(result.err(), Some(RunError::Failed("cancelled".into())));
        assert!(started.elapsed() < Duration::from_secs(15));
    }

    #[tokio::test]
    async fn early_exit_reports_stderr_and_exit_code() {
        let mut cmd = script(
            "echo 'error: unknown option' >&2; exit 2",
            "[Console]::Error.WriteLine('error: unknown option'); exit 2",
        );
        let (_tx, mut rx) = oneshot::channel();
        let exit = run_child(&mut cmd, &big_input(), 30_000, &mut rx, &mut |_| {}).await.expect("stderr と終了コードが返る");
        assert_eq!(exit.exit_code, Some(2));
        assert!(exit.stderr.contains("unknown option"), "stderr: {}", exit.stderr);
    }

    #[tokio::test]
    async fn large_stderr_does_not_break_the_child() {
        let mut cmd = script(
            "cat >/dev/null; i=0; while [ $i -lt 2000 ]; do echo 'warning warning warning warning warning warning' >&2; i=$((i+1)); done; echo done",
            "$null = [Console]::In.ReadToEnd(); [Console]::Error.Write('w' * 100000); [Console]::Out.WriteLine('done')",
        );
        let (_tx, mut rx) = oneshot::channel();
        let mut lines = Vec::new();
        let exit = run_child(&mut cmd, b"prompt", 30_000, &mut rx, &mut |l| lines.push(l)).await.expect("正常に終わる");
        assert_eq!(exit.exit_code, Some(0));
        assert_eq!(lines, vec!["done".to_string()]);
        assert_eq!(exit.stderr.len(), STDERR_LIMIT);
    }

    #[tokio::test]
    async fn missing_program_is_reported_as_not_found() {
        let mut cmd = Command::new("ai-story-builder-no-such-program");
        let (_tx, mut rx) = oneshot::channel();
        let result = run_child(&mut cmd, b"", 1000, &mut rx, &mut |_| {}).await;
        assert_eq!(result.err(), Some(RunError::NotFound));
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
        let (_tx, rx) = oneshot::channel();
        let mut lines = Vec::new();
        let exit = generate(Cli::Claude, &args, rx, |l| lines.push(l)).await.expect("起動に失敗");

        let result = lines
            .iter()
            .find(|l| l.contains("\"type\":\"result\""))
            .unwrap_or_else(|| panic!("result 行がない。stderr: {}", exit.stderr));
        println!("{result}");
        assert!(result.contains("\"is_error\":false"));
        assert!(lines.iter().any(|l| l.contains("text_delta")));
    }
}
