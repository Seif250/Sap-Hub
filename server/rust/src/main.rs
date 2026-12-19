use axum::{
    body::Body,
    extract::{ConnectInfo, OriginalUri, State},
    http::{header, HeaderValue, Method, Request, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use bytes::Bytes;
use reqwest::{redirect::Policy, Client};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::{Ipv4Addr, Ipv6Addr, SocketAddr},
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    fs::{self, OpenOptions},
    io::AsyncWriteExt,
    net::TcpListener,
    sync::{broadcast, RwLock},
};

const DEFAULT_SAP_REFERER: &str =
    "https://prd-sap.sms.britishcouncil.org/sap/bc/webdynpro/sap/z_her_wa_student?WDCONFIGURATIONID=Z_HER_AC_STUDENT";
const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const MAX_TRAFFIC_LOG_BYTES: u64 = 5_242_880;
const MAX_SNIPPET_CHARS: usize = 12_000;

struct CookieState {
    last_synced_cookie: String,
    last_synced_time: String,
}

struct AppState {
    base_dir: PathBuf,
    http_client: Client,
    cookie_state: RwLock<CookieState>,
    latest_fpl9_item: RwLock<Option<Value>>,
    static_cache: RwLock<HashMap<PathBuf, (SystemTime, Bytes, &'static str)>>,
    shutdown_tx: broadcast::Sender<()>,
}

#[derive(Deserialize, Default)]
struct SyncCookiesPayload {
    #[serde(default)]
    cookie: String,
    #[serde(rename = "hasSessionId", default)]
    has_session_id: bool,
}

#[derive(Deserialize, Default)]
struct SapProxyPayload {
    #[serde(default)]
    url: String,
    #[serde(default)]
    method: String,
    #[serde(default)]
    cookie: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    referer: String,
}

struct CliArgs {
    port: u16,
    open_browser: bool,
    lan: bool,
    background: bool,
    daemon: bool,
    restart: bool,
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn parse_args() -> CliArgs {
    let mut port: u16 = 8787;
    let mut open_browser = false;
    let mut lan = false;
    let mut background = false;
    let mut daemon = false;
    let mut restart = false;
    let args: Vec<String> = std::env::args().collect();

    // Zero-arg double-click in Windows Explorer: run silently in background & open browser!
    if args.len() == 1 {
        return CliArgs {
            port,
            open_browser: true,
            lan: false,
            background: true,
            daemon: false,
            restart: false,
        };
    }

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--port" | "-p" => {
                if let Some(val) = args.get(i + 1) {
                    if let Ok(parsed) = val.parse::<u16>() {
                        port = parsed;
                    }
                    i += 1;
                }
            }
            "--open" => open_browser = true,
            "--lan" => lan = true,
            "--background" => background = true,
            "--daemon" => daemon = true,
            "--restart" => restart = true,
            _ => {}
        }
        i += 1;
    }
    CliArgs {
        port,
        open_browser,
        lan,
        background,
        daemon,
        restart,
    }
}

fn is_port_listening(port: u16) -> bool {
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(150)).is_ok()
}

fn spawn_detached_background(cli: &CliArgs) {
    let local_url = format!("http://localhost:{}", cli.port);
    if !cli.restart && is_port_listening(cli.port) {
        if cli.open_browser {
            open_default_browser(&local_url);
        }
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cmd = std::process::Command::new(exe);
        cmd.arg("--daemon")
            .arg("--port")
            .arg(cli.port.to_string())
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        if cli.open_browser {
            cmd.arg("--open");
        }
        if cli.lan {
            cmd.arg("--lan");
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let _ = cmd.spawn();
    }
}

fn strip_bom_and_trim(s: &str) -> String {
    s.trim_start_matches('\u{feff}').trim().to_string()
}

fn now_iso_local_like() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("{secs}")
}

fn resolve_base_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            if parent.join("index.html").is_file() {
                return parent.to_path_buf();
            }
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn runtime_dir(base_dir: &Path) -> PathBuf {
    base_dir.join("server").join("runtime")
}

fn cookie_file_path(base_dir: &Path) -> PathBuf {
    runtime_dir(base_dir).join("active_cookie.txt")
}

fn traffic_log_dir(base_dir: &Path) -> PathBuf {
    runtime_dir(base_dir).join("traffic_logs")
}

fn read_cookie_from_disk(base_dir: &Path) -> String {
    let primary = cookie_file_path(base_dir);
    if let Ok(raw) = std::fs::read_to_string(&primary) {
        return strip_bom_and_trim(&raw);
    }
    let legacy = base_dir.join("active_cookie.txt");
    match std::fs::read_to_string(legacy) {
        Ok(raw) => strip_bom_and_trim(&raw),
        Err(_) => String::new(),
    }
}

fn mime_for_ext(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        _ => "application/octet-stream",
    }
}

fn is_forbidden_path(clean_rel: &str) -> bool {
    if clean_rel.contains("..") {
        return true;
    }
    let lower = clean_rel.to_ascii_lowercase().replace('\\', "/");
    if lower.starts_with("api/")
        || lower == ".git"
        || lower.starts_with(".git/")
        || lower == "server"
        || lower.starts_with("server/")
        || lower == "scripts"
        || lower.starts_with("scripts/")
        || lower == "dist"
        || lower.starts_with("dist/")
        || lower == "rust-server"
        || lower.starts_with("rust-server/")
        || lower == "traffic_logs"
        || lower.starts_with("traffic_logs/")
        || lower == "active_cookie.txt"
        || lower == ".assetsignore"
        || lower == ".gitignore"
        || lower == "wrangler.toml"
        || lower == "_headers"
        || lower == "readme.md"
        || lower.ends_with(".exe")
        || lower.ends_with(".ps1")
        || lower.ends_with(".bat")
        || lower.ends_with(".lnk")
        || lower.ends_with(".zip")
        || lower.ends_with(".vbs")
    {
        return true;
    }
    false
}

async fn cors_middleware(req: Request<Body>, next: Next) -> Response {
    let is_options = req.method() == Method::OPTIONS;
    let mut resp = if is_options {
        StatusCode::OK.into_response()
    } else {
        next.run(req).await
    };
    let headers = resp.headers_mut();
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Content-Type, X-Sap-Cookie, Authorization"),
    );
    resp
}

async fn api_ping() -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "status": "running",
        "engine": "rust"
    }))
}

async fn api_shutdown(
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> impl IntoResponse {
    if !addr.ip().is_loopback() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "ok": false, "error": "Loopback only" })),
        );
    }
    let _ = state.shutdown_tx.send(());
    (
        StatusCode::OK,
        Json(json!({ "ok": true, "message": "Shutting down" })),
    )
}

async fn api_sync_cookies(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<SyncCookiesPayload>,
) -> impl IntoResponse {
    let synced = strip_bom_and_trim(&payload.cookie);
    if !synced.is_empty() {
        let should_write = {
            let mut cs = state.cookie_state.write().await;
            let changed = cs.last_synced_cookie != synced;
            cs.last_synced_cookie = synced.clone();
            cs.last_synced_time = now_iso_local_like();
            changed
        };
        if should_write {
            let rt_dir = runtime_dir(&state.base_dir);
            let _ = fs::create_dir_all(&rt_dir).await;
            let cookie_file = cookie_file_path(&state.base_dir);
            let _ = fs::write(&cookie_file, synced.as_bytes()).await;
            println!(
                "[Auto-Sync] Received fresh SAP cookies from Extension! (HasSession: {})",
                payload.has_session_id
            );
        }
    }
    Json(json!({ "ok": true, "message": "Cookies synced successfully" }))
}

async fn api_get_cookies(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let (mut cookie, updated_at) = {
        let cs = state.cookie_state.read().await;
        (cs.last_synced_cookie.clone(), cs.last_synced_time.clone())
    };
    if cookie.is_empty() {
        let from_disk = read_cookie_from_disk(&state.base_dir);
        if !from_disk.is_empty() {
            let mut cs = state.cookie_state.write().await;
            cs.last_synced_cookie = from_disk.clone();
            cookie = from_disk;
        }
    }
    let has_cookie = !cookie.is_empty();
    let has_session = cookie.contains("SAP_SESSIONID");
    Json(json!({
        "ok": true,
        "hasCookie": has_cookie,
        "hasSessionId": has_session,
        "cookie": cookie,
        "updatedAt": updated_at
    }))
}

async fn api_log_traffic(
    State(state): State<Arc<AppState>>,
    Json(item): Json<Value>,
) -> impl IntoResponse {
    let url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
    let action = item
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or("SAP Event");
    let status_str = match item.get("status") {
        Some(v) if !v.is_null() => format!("Status {}", v),
        _ => "Outgoing".to_string(),
    };
    let is_webgui = url.contains("webgui");
    let is_balance = action.contains("Account balance");

    let snippet_val = item.get("responseSnippet").cloned().unwrap_or(Value::Null);
    if is_webgui || is_balance {
        let fpl9 = json!({
            "timestamp": item.get("timestamp").cloned().unwrap_or(Value::Null),
            "action": item.get("action").cloned().unwrap_or(Value::Null),
            "url": item.get("url").cloned().unwrap_or(Value::Null),
            "responseSnippet": snippet_val.clone()
        });
        let mut slot = state.latest_fpl9_item.write().await;
        *slot = Some(fpl9);
    }

    let compact_snippet = match snippet_val.as_str() {
        Some(s) if !is_webgui && s.chars().count() > MAX_SNIPPET_CHARS => {
            let truncated: String = s.chars().take(MAX_SNIPPET_CHARS).collect();
            Value::String(truncated)
        }
        _ => snippet_val,
    };

    let compact_obj = json!({
        "timestamp": item.get("timestamp").cloned().unwrap_or(Value::Null),
        "action": item.get("action").cloned().unwrap_or(Value::Null),
        "userClick": item.get("userClick").cloned().unwrap_or(Value::Null),
        "userInput": item.get("userInput").cloned().unwrap_or(Value::Null),
        "method": item.get("method").cloned().unwrap_or(Value::Null),
        "status": item.get("status").cloned().unwrap_or(Value::Null),
        "url": item.get("url").cloned().unwrap_or(Value::Null),
        "requestBody": item.get("requestBody").cloned().unwrap_or(Value::Null),
        "responseSnippet": compact_snippet
    });

    if let Ok(line) = serde_json::to_string(&compact_obj) {
        println!(
            "[SAP Traffic] {} - {} ({} bytes)",
            action,
            status_str,
            line.len()
        );
        let traffic_dir = traffic_log_dir(&state.base_dir);
        let _ = fs::create_dir_all(&traffic_dir).await;
        let traffic_file = traffic_dir.join("traffic.jsonl");
        let too_big = fs::metadata(&traffic_file)
            .await
            .map(|m| m.len() > MAX_TRAFFIC_LOG_BYTES)
            .unwrap_or(false);
        let open_res = if too_big {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&traffic_file)
                .await
        } else {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(&traffic_file)
                .await
        };
        if let Ok(mut f) = open_res {
            let _ = f.write_all(line.as_bytes()).await;
            let _ = f.write_all(b"\n").await;
        }
    }

    if let Some(raw_cookie) = item.get("cookie").and_then(|v| v.as_str()) {
        let clean_cookie = strip_bom_and_trim(raw_cookie);
        if clean_cookie.contains("SAP_SESSIONID") {
            let changed = {
                let mut cs = state.cookie_state.write().await;
                let diff = cs.last_synced_cookie != clean_cookie;
                cs.last_synced_cookie = clean_cookie.clone();
                cs.last_synced_time = now_iso_local_like();
                diff
            };
            if changed {
                let rt_dir = runtime_dir(&state.base_dir);
                let _ = fs::create_dir_all(&rt_dir).await;
                let cookie_file = cookie_file_path(&state.base_dir);
                let _ = fs::write(&cookie_file, clean_cookie.as_bytes()).await;
            }
        }
    }

    Json(json!({ "ok": true, "logged": true }))
}

async fn api_recorder_recent(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let slot = state.latest_fpl9_item.read().await;
    let items: Vec<Value> = match slot.as_ref() {
        Some(v) => vec![v.clone()],
        None => vec![],
    };
    Json(json!({
        "ok": true,
        "total": items.len(),
        "items": items
    }))
}

async fn api_recorder_clear(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let traffic_file = traffic_log_dir(&state.base_dir).join("traffic.jsonl");
    if traffic_file.exists() {
        let _ = fs::write(&traffic_file, b"").await;
    }
    Json(json!({ "ok": true, "message": "Traffic log cleared" }))
}

async fn api_sap(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<SapProxyPayload>,
) -> impl IntoResponse {
    let target_url = payload.url.trim().to_string();
    if target_url.is_empty() {
        return Json(json!({
            "ok": false,
            "status": 400,
            "error": "Missing target URL",
            "body": ""
        }));
    }

    let method = if payload.method.trim().is_empty() {
        "GET".to_string()
    } else {
        payload.method.trim().to_ascii_uppercase()
    };
    let referer = if payload.referer.trim().is_empty() {
        DEFAULT_SAP_REFERER.to_string()
    } else {
        payload.referer.trim().to_string()
    };

    let mut cookie = strip_bom_and_trim(&payload.cookie);
    if cookie.is_empty() {
        cookie = {
            let cs = state.cookie_state.read().await;
            cs.last_synced_cookie.clone()
        };
        if cookie.is_empty() {
            let from_disk = read_cookie_from_disk(&state.base_dir);
            if !from_disk.is_empty() {
                let mut cs = state.cookie_state.write().await;
                cs.last_synced_cookie = from_disk.clone();
                cookie = from_disk;
            }
        }
    }

    println!("[SAP Proxy] {} {}", method, target_url);

    let mut req = if method == "POST" {
        state
            .http_client
            .post(&target_url)
            .header(
                header::CONTENT_TYPE,
                "application/x-www-form-urlencoded; charset=utf-8",
            )
            .body(payload.body)
    } else {
        state.http_client.get(&target_url)
    };

    req = req
        .header(header::ACCEPT, "*/*")
        .header(header::REFERER, &referer)
        .header(header::ACCEPT_LANGUAGE, "en-GB,en;q=0.9,en-US;q=0.8")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::PRAGMA, "no-cache")
        .header("X-Requested-With", "XMLHttpRequest")
        .header("X-XHR-Logon", "accept");

    if !cookie.is_empty() {
        req = req.header(header::COOKIE, &cookie);
    }

    match req.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let final_url = resp.url().to_string();
            let session_state = resp
                .headers()
                .get("sap-session-state")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let has_xhr_logon = resp.headers().contains_key("x-xhr-logon");

            let set_cookies: Vec<String> = resp
                .headers()
                .get_all(header::SET_COOKIE)
                .iter()
                .filter_map(|v| v.to_str().ok())
                .map(|s| s.to_string())
                .collect();
            let set_cookie_joined = if set_cookies.is_empty() {
                Value::Null
            } else {
                Value::String(set_cookies.join(", "))
            };

            let res_text = resp.text().await.unwrap_or_default();

            if (200..300).contains(&status) {
                Json(json!({
                    "ok": true,
                    "status": status,
                    "finalUrl": final_url,
                    "setCookie": set_cookie_joined,
                    "sessionState": session_state,
                    "body": res_text
                }))
            } else {
                let is_expired = status == 401 || status == 403 || has_xhr_logon;
                let err_msg = if is_expired {
                    format!(
                        "SAP session expired (HTTP {}). Please paste a fresh cookie/fetch from your SAP tab.",
                        status
                    )
                } else {
                    format!("SAP HTTP error {}", status)
                };
                println!("[SAP Proxy Error] {} : {}", status, err_msg);
                Json(json!({
                    "ok": false,
                    "status": status,
                    "error": err_msg,
                    "sessionExpired": is_expired,
                    "body": res_text
                }))
            }
        }
        Err(err) => {
            println!("[SAP Proxy Error] {}", err);
            Json(json!({
                "ok": false,
                "status": 500,
                "error": err.to_string(),
                "body": ""
            }))
        }
    }
}

async fn static_handler(
    State(state): State<Arc<AppState>>,
    OriginalUri(uri): OriginalUri,
) -> Response {
    let raw_path = uri.path();
    let rel = if raw_path == "/" || raw_path.is_empty() {
        "index.html"
    } else if raw_path == "/tests.html" {
        "tests/tests.html"
    } else {
        raw_path.trim_start_matches('/')
    };

    if is_forbidden_path(rel) {
        return StatusCode::NOT_FOUND.into_response();
    }

    let file_path = state.base_dir.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
    let meta = match fs::metadata(&file_path).await {
        Ok(m) if m.is_file() => m,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let modified = meta.modified().unwrap_or(UNIX_EPOCH);

    let cached = {
        let cache = state.static_cache.read().await;
        cache.get(&file_path).and_then(|(ts, bytes, mime)| {
            if *ts == modified {
                Some((bytes.clone(), *mime))
            } else {
                None
            }
        })
    };

    let (bytes, mime) = match cached {
        Some(hit) => hit,
        None => match fs::read(&file_path).await {
            Ok(data) => {
                let b = Bytes::from(data);
                let m = mime_for_ext(&file_path);
                let mut cache = state.static_cache.write().await;
                cache.insert(file_path.clone(), (modified, b.clone(), m));
                (b, m)
            }
            Err(_) => return StatusCode::NOT_FOUND.into_response(),
        },
    };

    let is_immutable_vendor = rel.to_ascii_lowercase().starts_with("src/vendor/")
        && uri.query().map(|q| q.contains("v=")).unwrap_or(false);
    let cache_ctrl = if is_immutable_vendor {
        "public, max-age=31536000, immutable"
    } else {
        "no-store, no-cache, must-revalidate"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, cache_ctrl)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn try_shutdown_previous(client: &Client, port: u16) {
    let url = format!("http://127.0.0.1:{}/api/shutdown", port);
    let resp = client
        .post(&url)
        .timeout(Duration::from_millis(400))
        .send()
        .await;
    if resp.is_ok() {
        tokio::time::sleep(Duration::from_millis(250)).await;
        return;
    }
    // Best-effort check: stop any old PowerShell server.ps1 owned by current user if port is still bound
    if TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await.is_err() {
        let cmd = "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe' OR Name='pwsh.exe'\" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'server\\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
        let _ = tokio::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", cmd])
            .output()
            .await;
        tokio::time::sleep(Duration::from_millis(350)).await;
    }
}

fn open_default_browser(url: &str) {
    let _ = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();
}

#[tokio::main]
async fn main() {
    let cli = parse_args();
    if cli.background && !cli.daemon {
        spawn_detached_background(&cli);
        return;
    }
    let base_dir = resolve_base_dir();

    let http_client = Client::builder()
        .pool_max_idle_per_host(16)
        .pool_idle_timeout(Duration::from_secs(120))
        .tcp_keepalive(Duration::from_secs(45))
        .tcp_nodelay(true)
        .gzip(true)
        .deflate(true)
        .redirect(Policy::limited(10))
        .timeout(Duration::from_secs(60))
        .user_agent(DEFAULT_USER_AGENT)
        .build()
        .expect("Failed to build pooled HTTP client");

    try_shutdown_previous(&http_client, cli.port).await;

    let initial_cookie = read_cookie_from_disk(&base_dir);
    let (shutdown_tx, _) = broadcast::channel::<()>(4);

    let state = Arc::new(AppState {
        base_dir: base_dir.clone(),
        http_client,
        cookie_state: RwLock::new(CookieState {
            last_synced_cookie: initial_cookie,
            last_synced_time: String::new(),
        }),
        latest_fpl9_item: RwLock::new(None),
        static_cache: RwLock::new(HashMap::new()),
        shutdown_tx: shutdown_tx.clone(),
    });

    let app = Router::new()
        .route("/api/ping", get(api_ping))
        .route("/api/shutdown", post(api_shutdown))
        .route("/api/sync-cookies", post(api_sync_cookies))
        .route("/api/get-cookies", get(api_get_cookies))
        .route("/api/log-traffic", post(api_log_traffic))
        .route("/api/recorder/recent", get(api_recorder_recent))
        .route("/api/recorder/clear", post(api_recorder_clear))
        .route("/api/sap", post(api_sap))
        .fallback(static_handler)
        .layer(middleware::from_fn(cors_middleware))
        .with_state(state);

    let local_url = format!("http://localhost:{}", cli.port);

    println!("=========================================================");
    println!("  SAP Student Hub Local Server (Rust Turbo Engine)");
    println!("  Local URL: {}", local_url);
    println!("  Root Dir : {}", base_dir.display());
    if cli.lan {
        println!("  Mode     : LAN (0.0.0.0:{})", cli.port);
    } else {
        println!("  Mode     : Zero-Admin Loopback (127.0.0.1 + [::1])");
    }
    println!("  Keep this window open while using the tool.");
    println!("=========================================================");

    if cli.lan {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, cli.port))
            .await
            .unwrap_or_else(|e| panic!("Failed to bind 0.0.0.0:{}: {}", cli.port, e));
        if cli.open_browser {
            open_default_browser(&local_url);
        }
        let mut rx = shutdown_tx.subscribe();
        let make_svc = app.into_make_service_with_connect_info::<SocketAddr>();
        let _ = axum::serve(listener, make_svc)
            .with_graceful_shutdown(async move {
                let _ = rx.recv().await;
            })
            .await;
    } else {
        let v4_listener = TcpListener::bind((Ipv4Addr::LOCALHOST, cli.port))
            .await
            .unwrap_or_else(|e| panic!("Failed to bind 127.0.0.1:{}: {}", cli.port, e));
        let v6_listener = TcpListener::bind((Ipv6Addr::LOCALHOST, cli.port))
            .await
            .ok();

        if cli.open_browser {
            open_default_browser(&local_url);
        }

        let app_v4 = app.clone().into_make_service_with_connect_info::<SocketAddr>();
        let mut rx_v4 = shutdown_tx.subscribe();
        let v4_task = tokio::spawn(async move {
            let _ = axum::serve(v4_listener, app_v4)
                .with_graceful_shutdown(async move {
                    let _ = rx_v4.recv().await;
                })
                .await;
        });

        let v6_task = v6_listener.map(|listener| {
            let app_v6 = app.into_make_service_with_connect_info::<SocketAddr>();
            let mut rx_v6 = shutdown_tx.subscribe();
            tokio::spawn(async move {
                let _ = axum::serve(listener, app_v6)
                    .with_graceful_shutdown(async move {
                        let _ = rx_v6.recv().await;
                    })
                    .await;
            })
        });

        let mut rx_main = shutdown_tx.subscribe();
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                let _ = shutdown_tx.send(());
            }
            _ = rx_main.recv() => {}
        }
        let _ = v4_task.await;
        if let Some(t) = v6_task {
            let _ = t.await;
        }
    }
}
