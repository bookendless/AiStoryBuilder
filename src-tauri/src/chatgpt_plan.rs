//! Sign in with ChatGPT（ChatGPT プランの利用枠）で Responses API を呼ぶ。
//!
//! OpenAI がオープンソース・ローカル実行のアプリ向けに公開している公式の経路
//! （https://developers.openai.com/siwc/token-sharing-open-source）に沿って実装している。
//!
//! 設計上の要点:
//! - トークンは Rust 側だけで持ち、WebView には一切渡さない。画面に返すのはメールアドレスと
//!   生成結果だけ。WebView 内のスクリプトからトークンを読まれないようにするため。
//! - ログインは公式のブラウザ画面で行い、127.0.0.1 の一時ポートでコールバックを受ける。
//!   事前登録は不要で、初回は client_id=dynamic_agent_client で認可すると、
//!   この端末用の client_id が発行される。発行された client_id は再ログインで使い回す。
//! - アクセストークンは1時間で切れる。期限の近いものは呼び出し前にリフレッシュする。
//!   リフレッシュトークンは使うたびに入れ替わるため、更新処理は直列化する。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

const AUTHORIZE_URL: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN_URL: &str = "https://auth.openai.com/api/accounts/oauth/token";
const JWKS_URL: &str = "https://auth.openai.com/.well-known/jwks.json";
const ISSUER: &str = "https://auth.openai.com";
const API_BASE: &str = "https://api.openai.com/v1";
const SCOPES: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
/// プラン利用の許可を表すスコープ。これが付かなければ同意画面で利用が拒否されている
const PLAN_SCOPE: &str = "chatgpt.tokens.use.direct";
/// 初回登録時に OpenAI 側へ伝えるアプリ名。公式の指針で一貫させることになっている
const AGENT_NAME: &str = "AI Story Builder";
/// ChatGPT 側で利用量を確認・制限する画面（公式 UI 指針の「Manage usage」の遷移先）
const MANAGE_USAGE_URL: &str = "https://chatgpt.com/settings/usage";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
/// 1接続あたりリクエストヘッダーを待つ時間。ブラウザが先回りで開いて何も送らない接続に
/// 居座られると本物のコールバックを受け付けられないため、短く区切って次の接続へ進む
const CALLBACK_READ_TIMEOUT: Duration = Duration::from_secs(3);
/// これより残り時間が短いアクセストークンは使わずにリフレッシュする
const REFRESH_MARGIN_SECS: u64 = 60;

/// ログインし直しが必要なことを画面側に伝える目印
const ERR_SIGNIN_REQUIRED: &str = "signin_required";

pub struct ChatGptPlan {
    cancels: Mutex<HashMap<String, oneshot::Sender<()>>>,
    /// 回転するリフレッシュトークンを2つの呼び出しが同時に使うと、片方が失効扱いになるため直列化する
    token_lock: tokio::sync::Mutex<()>,
    http: reqwest::Client,
}

impl Default for ChatGptPlan {
    fn default() -> Self {
        Self {
            cancels: Mutex::new(HashMap::new()),
            token_lock: tokio::sync::Mutex::new(()),
            http: reqwest::Client::new(),
        }
    }
}

/// 端末の識別子と、発行済みの client_id。ログアウトしても残す（再ログインで使い回すため）
#[derive(Serialize, Deserialize)]
struct HostInfo {
    ext_agent_host_id: String,
    #[serde(default)]
    client_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Credentials {
    email: Option<String>,
    subject: String,
    client_id: String,
    access_token: String,
    refresh_token: String,
    /// アクセストークンの有効期限（UNIX 秒）
    expires_at: u64,
    scopes: Vec<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
}

#[derive(Deserialize)]
struct IdClaims {
    sub: String,
    email: Option<String>,
    nonce: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInResult {
    email: Option<String>,
    /// この端末で初めてのログインか。初回だけ利用枠の説明を出す（公式 UI 指針）
    first_sign_in: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanStatus {
    signed_in: bool,
    email: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanModel {
    slug: String,
    display_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateArgs {
    request_id: String,
    model: String,
    instructions: String,
    input: String,
    timeout_ms: u64,
    temperature: Option<f32>,
    max_output_tokens: Option<u32>,
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// requestId はキャンセル用のキーにだけ使うが、念のため形を制限する
fn is_safe_request_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn truncate(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("データフォルダを取得できません: {e}"))?
        .join("chatgpt-plan");
    std::fs::create_dir_all(&dir).map_err(|e| format!("データフォルダを作成できません: {e}"))?;
    Ok(dir)
}

/// 本人だけが読めるファイルとして書く。途中で落ちても壊れたファイルが残らないよう、一時ファイル経由で置き換える
fn write_private(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, json).map_err(|e| format!("保存できません: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&tmp, path).map_err(|e| format!("保存できません: {e}"))
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let bytes = std::fs::read(path).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn host_path(dir: &Path) -> PathBuf {
    dir.join("host.json")
}

fn credentials_path(dir: &Path) -> PathBuf {
    dir.join("credentials.json")
}

fn load_or_create_host(dir: &Path) -> Result<HostInfo, String> {
    if let Some(host) = read_json::<HostInfo>(&host_path(dir)) {
        return Ok(host);
    }
    // 識別子にメールアドレスなど利用者を特定できる値を入れてはならない（公式の指定）
    let host = HostInfo {
        ext_agent_host_id: format!("urn:uuid:{}", uuid::Uuid::new_v4()),
        client_id: None,
    };
    write_private(&host_path(dir), &host)?;
    Ok(host)
}

fn clear_credentials(dir: &Path) {
    let _ = std::fs::remove_file(credentials_path(dir));
}

struct Callback {
    code: String,
    client_id: Option<String>,
}

async fn respond_html(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\"><title>AI Story Builder</title></head>\
         <body style=\"font-family:sans-serif;padding:3em;text-align:center\"><p>{message}</p></body></html>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
    // 相手が閉じるまで読み捨ててから手放す。すぐに閉じると Windows では接続がリセットされ、
    // 送ったはずの応答（「ログインしました」の画面）がブラウザに届かないことがある
    let mut sink = [0u8; 1024];
    let _ = tokio::time::timeout(Duration::from_secs(2), async {
        while matches!(stream.read(&mut sink).await, Ok(n) if n > 0) {}
    })
    .await;
}

/// ブラウザからのリダイレクトを1件受け取る。/callback 以外（favicon など）は 404 を返して待ち続ける
async fn wait_for_callback(listener: &TcpListener, expected_state: &str) -> Result<Callback, String> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(|e| format!("コールバックを受け取れません: {e}"))?;
        let mut buf = vec![0u8; 8192];
        let mut len = 0;
        // リクエスト行とヘッダーの終わりまで読む（本文は無い）
        let read_headers = async {
            while len < buf.len() {
                match stream.read(&mut buf[len..]).await {
                    Ok(0) => break,
                    Ok(n) => {
                        len += n;
                        if buf[..len].windows(4).any(|w| w == b"\r\n\r\n") {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        };
        if tokio::time::timeout(CALLBACK_READ_TIMEOUT, read_headers).await.is_err() {
            continue;
        }
        let request = String::from_utf8_lossy(&buf[..len]);
        let path = request.lines().next().and_then(|line| line.split_whitespace().nth(1)).unwrap_or("");
        if !path.starts_with("/callback") {
            respond_html(&mut stream, "404 Not Found", "").await;
            continue;
        }
        let url = url::Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| e.to_string())?;
        let params: HashMap<String, String> = url.query_pairs().into_owned().collect();

        // state が違うリクエストは別の誰かが投げたものとみなし、コードを使わない（CSRF 対策）
        if params.get("state").map(String::as_str) != Some(expected_state) {
            respond_html(&mut stream, "400 Bad Request", "ログイン要求が一致しません。アプリからもう一度やり直してください。").await;
            return Err("ログイン要求が一致しませんでした。もう一度やり直してください".into());
        }
        if let Some(error) = params.get("error") {
            respond_html(&mut stream, "200 OK", "ログインは完了しませんでした。このタブを閉じてアプリに戻ってください。").await;
            return Err(format!("denied:{error}"));
        }
        let Some(code) = params.get("code").cloned() else {
            respond_html(&mut stream, "400 Bad Request", "認可コードを受け取れませんでした。").await;
            return Err("認可コードを受け取れませんでした".into());
        };
        respond_html(&mut stream, "200 OK", "ログインしました。このタブを閉じて AI Story Builder に戻ってください。").await;
        return Ok(Callback { code, client_id: params.get("client_id").cloned() });
    }
}

/// ID トークンの署名・発行者・宛先・nonce を検証し、利用者の識別子とメールアドレスを取り出す
async fn verify_id_token(http: &reqwest::Client, token: &str, client_id: &str, nonce: &str) -> Result<IdClaims, String> {
    let header = decode_header(token).map_err(|e| format!("ID トークンを読めません: {e}"))?;
    let kid = header.kid.ok_or("ID トークンに鍵の識別子がありません")?;
    let jwks: JwkSet = http
        .get(JWKS_URL)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("署名鍵を取得できません: {e}"))?
        .json()
        .await
        .map_err(|e| format!("署名鍵を読めません: {e}"))?;
    let jwk = jwks.find(&kid).ok_or("ID トークンの署名鍵が見つかりません")?;
    let key = DecodingKey::from_jwk(jwk).map_err(|e| format!("署名鍵を使えません: {e}"))?;
    let mut validation = Validation::new(Algorithm::RS256);
    validation.set_issuer(&[ISSUER]);
    validation.set_audience(&[client_id]);
    let data = decode::<IdClaims>(token, &key, &validation).map_err(|e| format!("ID トークンの検証に失敗しました: {e}"))?;
    if data.claims.nonce.as_deref() != Some(nonce) {
        return Err("ID トークンの検証に失敗しました（nonce 不一致）".into());
    }
    Ok(data.claims)
}

/// トークンエンドポイントのエラーが「リフレッシュトークンの失効」を表すか
fn is_expired_grant_error(body: &str) -> bool {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else {
        return false;
    };
    let error = value.get("error");
    let code = error
        .and_then(|e| e.as_str())
        .or_else(|| error.and_then(|e| e.get("code")).and_then(|c| c.as_str()))
        .unwrap_or("");
    matches!(code, "invalid_grant" | "refresh_token_expired" | "token_expired")
}

fn scopes_of(scope: Option<&str>) -> Vec<String> {
    scope.map(|s| s.split_whitespace().map(String::from).collect()).unwrap_or_default()
}

#[tauri::command]
pub async fn chatgpt_sign_in(
    app: AppHandle,
    state: State<'_, ChatGptPlan>,
    request_id: String,
) -> Result<SignInResult, String> {
    if !is_safe_request_id(&request_id) {
        return Err("不正なリクエストIDです".into());
    }
    let (cancel_tx, cancel_rx) = oneshot::channel();
    state.cancels.lock().unwrap().insert(request_id.clone(), cancel_tx);
    let result = sign_in(&app, &state, cancel_rx).await;
    state.cancels.lock().unwrap().remove(&request_id);
    result
}

async fn sign_in(app: &AppHandle, state: &ChatGptPlan, cancel_rx: oneshot::Receiver<()>) -> Result<SignInResult, String> {
    let dir = data_dir(app)?;
    let mut host = load_or_create_host(&dir)?;
    let first_sign_in = host.client_id.is_none();

    let verifier = random_token(32);
    let oauth_state = random_token(16);
    let nonce = random_token(16);
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("ログイン用のポートを開けません: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let client_id_param = host.client_id.clone().unwrap_or_else(|| "dynamic_agent_client".into());
    let mut params: Vec<(&str, String)> = vec![("client_id", client_id_param)];
    // アプリ名は初回登録時だけ送る（再認可では省く、という公式の指定）
    if first_sign_in {
        params.push(("agent_name_hint", AGENT_NAME.into()));
    }
    params.extend([
        ("ext_agent_host_id", host.ext_agent_host_id.clone()),
        ("response_type", "code".into()),
        ("redirect_uri", redirect_uri.clone()),
        ("scope", SCOPES.into()),
        ("resource", API_BASE.into()),
        ("state", oauth_state.clone()),
        ("nonce", nonce.clone()),
        ("code_challenge_method", "S256".into()),
        ("code_challenge", pkce_challenge(&verifier)),
    ]);
    let authorize_url = url::Url::parse_with_params(AUTHORIZE_URL, &params).map_err(|e| e.to_string())?;
    app.opener()
        .open_url(authorize_url.as_str(), None::<&str>)
        .map_err(|e| format!("ブラウザを開けません: {e}"))?;

    let callback = tokio::select! {
        result = wait_for_callback(&listener, &oauth_state) => result,
        _ = cancel_rx => Err("cancelled".to_string()),
        _ = tokio::time::sleep(SIGN_IN_TIMEOUT) => Err("timeout".to_string()),
    };
    let callback = match callback {
        Ok(callback) => callback,
        Err(error) => {
            // 保存済みの client_id が取り消されていた場合に備え、次回は新規登録からやり直せるようにする
            if error.starts_with("denied:") && !first_sign_in && error.contains("client") {
                host.client_id = None;
                let _ = write_private(&host_path(&dir), &host);
            }
            return Err(error);
        }
    };

    let client_id = callback
        .client_id
        .or_else(|| host.client_id.clone())
        .ok_or("クライアントIDが発行されませんでした")?;
    host.client_id = Some(client_id.clone());
    write_private(&host_path(&dir), &host)?;

    let response = state
        .http
        .post(TOKEN_URL)
        .timeout(Duration::from_secs(30))
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id.as_str()),
            ("code", callback.code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("resource", API_BASE),
        ])
        .send()
        .await
        .map_err(|e| format!("トークンを取得できません: {e}"))?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("トークンを取得できません（{status}）: {}", truncate(&body, 500)));
    }
    let tokens: TokenResponse = response.json().await.map_err(|e| format!("トークンを読めません: {e}"))?;
    let id_token = tokens.id_token.as_deref().ok_or("ID トークンを受け取れませんでした")?;
    let claims = verify_id_token(&state.http, id_token, &client_id, &nonce).await?;

    let scopes = scopes_of(tokens.scope.as_deref());
    // 同意画面でプランの利用が許可されなかった。利用者の識別だけはできるが生成には使えない
    if !scopes.iter().any(|s| s == PLAN_SCOPE) {
        return Err("ChatGPT プランの利用が許可されませんでした。ログイン時の確認画面で利用を許可してください".into());
    }
    let refresh_token = tokens.refresh_token.ok_or("リフレッシュトークンを受け取れませんでした")?;

    let credentials = Credentials {
        email: claims.email.clone(),
        subject: claims.sub,
        client_id,
        access_token: tokens.access_token,
        refresh_token,
        expires_at: now_secs() + tokens.expires_in.unwrap_or(3600),
        scopes,
    };
    write_private(&credentials_path(&dir), &credentials)?;
    Ok(SignInResult { email: claims.email, first_sign_in })
}

/// 有効なアクセストークンを返す。期限が近ければリフレッシュし、失効していれば資格情報を消してログインを求める
async fn valid_access_token(app: &AppHandle, state: &ChatGptPlan) -> Result<String, String> {
    let _guard = state.token_lock.lock().await;
    let dir = data_dir(app)?;
    let mut credentials = read_json::<Credentials>(&credentials_path(&dir)).ok_or(ERR_SIGNIN_REQUIRED)?;
    if credentials.expires_at > now_secs() + REFRESH_MARGIN_SECS {
        return Ok(credentials.access_token);
    }

    let response = state
        .http
        .post(TOKEN_URL)
        .timeout(Duration::from_secs(30))
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", credentials.client_id.as_str()),
            ("refresh_token", credentials.refresh_token.as_str()),
            ("resource", API_BASE),
        ])
        .send()
        .await
        .map_err(|e| format!("トークンを更新できません: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        // 失効が確定したときだけ資格情報を消して再ログインを促す（公式の指定）。
        // それ以外の 400 まで消すと、一時的な不具合や送信内容の問題でも黙ってログアウトさせてしまう
        if status.as_u16() == 401 || is_expired_grant_error(&body) {
            clear_credentials(&dir);
            return Err(ERR_SIGNIN_REQUIRED.into());
        }
        return Err(format!("トークンを更新できません（{}）: {}", status.as_u16(), truncate(&body, 500)));
    }
    let tokens: TokenResponse = response.json().await.map_err(|e| format!("トークンを読めません: {e}"))?;
    // リフレッシュトークンは回転する。アクセストークン・期限・スコープと必ず一緒に置き換える
    credentials.access_token = tokens.access_token;
    if let Some(refresh_token) = tokens.refresh_token {
        credentials.refresh_token = refresh_token;
    }
    credentials.expires_at = now_secs() + tokens.expires_in.unwrap_or(3600);
    if tokens.scope.is_some() {
        credentials.scopes = scopes_of(tokens.scope.as_deref());
    }
    write_private(&credentials_path(&dir), &credentials)?;
    Ok(credentials.access_token)
}

#[tauri::command]
pub fn chatgpt_status(app: AppHandle) -> Result<PlanStatus, String> {
    let dir = data_dir(&app)?;
    let credentials = read_json::<Credentials>(&credentials_path(&dir));
    Ok(PlanStatus {
        signed_in: credentials.is_some(),
        email: credentials.and_then(|c| c.email),
    })
}

#[tauri::command]
pub fn chatgpt_sign_out(app: AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    clear_credentials(&dir);
    Ok(())
}

#[tauri::command]
pub fn chatgpt_open_manage_usage(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(MANAGE_USAGE_URL, None::<&str>)
        .map_err(|e| format!("ブラウザを開けません: {e}"))
}

#[tauri::command]
pub async fn chatgpt_list_models(app: AppHandle, state: State<'_, ChatGptPlan>) -> Result<Vec<PlanModel>, String> {
    let token = valid_access_token(&app, &state).await?;
    let response = state
        .http
        .get(format!("{API_BASE}/models"))
        .bearer_auth(token)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("モデル一覧を取得できません: {e}"))?;
    let status = response.status().as_u16();
    if status == 401 {
        clear_credentials(&data_dir(&app)?);
        return Err(ERR_SIGNIN_REQUIRED.into());
    }
    let body: serde_json::Value = if response.status().is_success() {
        response.json().await.map_err(|e| format!("モデル一覧を読めません: {e}"))?
    } else {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("http:{status}:{}", truncate(&text, 2000)));
    };
    // 公式の形は { models: [{ slug, display_name, visibility }] }。通常の API の { data: [{ id }] } にも備える
    let list = body.get("models").or_else(|| body.get("data")).and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let models = list
        .iter()
        .filter(|m| m.get("visibility").and_then(|v| v.as_str()).map_or(true, |v| v == "list"))
        .filter_map(|m| {
            let slug = m.get("slug").or_else(|| m.get("id"))?.as_str()?.to_string();
            let display_name = m.get("display_name").and_then(|v| v.as_str()).unwrap_or(&slug).to_string();
            Some(PlanModel { slug, display_name })
        })
        .collect();
    Ok(models)
}

#[tauri::command]
pub async fn chatgpt_generate(
    app: AppHandle,
    state: State<'_, ChatGptPlan>,
    args: GenerateArgs,
    on_event: Channel<String>,
) -> Result<(), String> {
    if !is_safe_request_id(&args.request_id) {
        return Err("不正なリクエストIDです".into());
    }
    let (cancel_tx, cancel_rx) = oneshot::channel();
    state.cancels.lock().unwrap().insert(args.request_id.clone(), cancel_tx);
    let result = generate(&app, &state, &args, cancel_rx, |line| {
        let _ = on_event.send(line);
    })
    .await;
    state.cancels.lock().unwrap().remove(&args.request_id);
    result
}

async fn generate(
    app: &AppHandle,
    state: &ChatGptPlan,
    args: &GenerateArgs,
    mut cancel_rx: oneshot::Receiver<()>,
    mut on_data: impl FnMut(String),
) -> Result<(), String> {
    let deadline = tokio::time::sleep(Duration::from_millis(args.timeout_ms.max(1)));
    tokio::pin!(deadline);

    let token = valid_access_token(app, state).await?;
    let mut body = serde_json::json!({
        "model": args.model,
        "instructions": args.instructions,
        "input": [{ "role": "user", "content": args.input }],
        // プラン利用では store:false と stream:true が必須
        "store": false,
        "stream": true,
    });
    if let Some(temperature) = args.temperature {
        body["temperature"] = serde_json::json!(temperature);
    }
    if let Some(max) = args.max_output_tokens {
        body["max_output_tokens"] = serde_json::json!(max);
    }

    let send = state.http.post(format!("{API_BASE}/responses")).bearer_auth(token).json(&body).send();
    let mut response = tokio::select! {
        result = send => result.map_err(|e| format!("リクエストを送れません: {e}"))?,
        _ = &mut cancel_rx => return Err("cancelled".into()),
        _ = &mut deadline => return Err("timeout".into()),
    };
    let status = response.status().as_u16();
    if !response.status().is_success() {
        let text = response.text().await.unwrap_or_default();
        if status == 401 {
            clear_credentials(&data_dir(app)?);
        }
        return Err(format!("http:{status}:{}", truncate(&text, 2000)));
    }

    // SSE を行単位に分け、data: の中身（JSON）だけを画面へ流す。
    // 行の区切りをバイト列で探してから文字列にするので、チャンク境界で日本語が割れても壊れない
    let mut buffer: Vec<u8> = Vec::new();
    let mut emit_lines = |buffer: &mut Vec<u8>, flush: bool| {
        loop {
            let end = match buffer.iter().position(|b| *b == b'\n') {
                Some(pos) => pos + 1,
                None if flush && !buffer.is_empty() => buffer.len(),
                None => break,
            };
            let line: Vec<u8> = buffer.drain(..end).collect();
            let line = String::from_utf8_lossy(&line);
            if let Some(data) = line.trim().strip_prefix("data:") {
                let data = data.trim();
                if !data.is_empty() && data != "[DONE]" {
                    on_data(data.to_string());
                }
            }
        }
    };
    loop {
        tokio::select! {
            chunk = response.chunk() => match chunk {
                Ok(Some(bytes)) => {
                    buffer.extend_from_slice(&bytes);
                    emit_lines(&mut buffer, false);
                }
                Ok(None) => break,
                Err(e) => return Err(format!("応答の受信に失敗しました: {e}")),
            },
            _ = &mut cancel_rx => return Err("cancelled".into()),
            _ = &mut deadline => return Err("timeout".into()),
        }
    }
    emit_lines(&mut buffer, true);
    Ok(())
}

#[tauri::command]
pub fn chatgpt_cancel(state: State<'_, ChatGptPlan>, request_id: String) {
    if let Some(tx) = state.cancels.lock().unwrap().remove(&request_id) {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_unpadded_base64url_sha256() {
        // 期待値は Python の base64.urlsafe_b64encode(hashlib.sha256(v).digest()).rstrip(b'=') で求めたもの
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFzcjk"),
            "PFsFsTKDLP_thy5N1cSZv-DW4MpaJ9P6cGk4wex4swE"
        );
    }

    #[test]
    fn random_tokens_are_url_safe_and_unique() {
        let a = random_token(32);
        let b = random_token(32);
        assert_ne!(a, b);
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    }

    #[test]
    fn scopes_are_split_on_whitespace() {
        assert_eq!(scopes_of(Some("openid chatgpt.tokens.use.direct")), vec!["openid", PLAN_SCOPE]);
        assert!(scopes_of(None).is_empty());
    }

    #[test]
    fn only_expired_grants_wipe_credentials() {
        assert!(is_expired_grant_error(r#"{"error":"invalid_grant","error_description":"x"}"#));
        assert!(is_expired_grant_error(r#"{"error":{"code":"refresh_token_expired","message":"x"}}"#));
        assert!(!is_expired_grant_error(r#"{"error":"invalid_request","error_description":"unknown parameter"}"#));
        assert!(!is_expired_grant_error("Bad Gateway"));
    }

    #[tokio::test]
    async fn callback_is_not_blocked_by_an_idle_preconnect() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        // ブラウザの先回り接続を模して、何も送らない接続を先に張っておく
        let idle = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let client = tokio::spawn(async move {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            stream.write_all(b"GET /callback?state=s&code=c HTTP/1.1\r\nHost: x\r\n\r\n").await.unwrap();
            let mut out = Vec::new();
            let _ = stream.read_to_end(&mut out).await;
        });
        let started = std::time::Instant::now();
        let callback = tokio::time::timeout(Duration::from_secs(15), wait_for_callback(&listener, "s"))
            .await
            .expect("先回り接続に塞がれてコールバックを受け取れない")
            .unwrap();
        assert_eq!(callback.code, "c");
        assert!(started.elapsed() < Duration::from_secs(10));
        drop(idle);
        client.await.unwrap();
    }

    #[tokio::test]
    async fn callback_rejects_mismatched_state_and_accepts_valid_code() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let send = move |path: &'static str| async move {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            stream.write_all(format!("GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes()).await.unwrap();
            let mut out = Vec::new();
            let result = stream.read_to_end(&mut out).await;
            assert!(result.is_ok(), "応答を受け取れない: {result:?}");
            String::from_utf8_lossy(&out).into_owned()
        };

        let client = tokio::spawn(send("/callback?state=wrong&code=abc"));
        assert!(wait_for_callback(&listener, "expected").await.is_err());
        assert!(client.await.unwrap().starts_with("HTTP/1.1 400"));

        let favicon = tokio::spawn(send("/favicon.ico"));
        let ok = tokio::spawn(async move {
            favicon.await.unwrap();
            send("/callback?state=expected&code=abc&client_id=oaiapp_1").await
        });
        let callback = wait_for_callback(&listener, "expected").await.unwrap();
        assert_eq!(callback.code, "abc");
        assert_eq!(callback.client_id.as_deref(), Some("oaiapp_1"));
        assert!(ok.await.unwrap().starts_with("HTTP/1.1 200"));
    }
}
