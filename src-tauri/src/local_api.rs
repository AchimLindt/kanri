// SPDX-FileCopyrightText: Copyright (c) 2026 AchimLindt
//
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! Local HTTP API (spec docs/specs/local-api.md).
//!
//! A small HTTP server on 127.0.0.1 that lets local tools (Claude skills, MCP clients) read and
//! create cards while Kanri is running. Rust only checks the request (host, origin, token, size)
//! and forwards it to the main window as the event `local-api:request`; the frontend answers via
//! the `local_api_respond` command. All board logic stays in the frontend store, so the store's
//! auto-save never overwrites changes made through the API.

use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const MAIN_WINDOW: &str = "main";
// name shared with utils/localApi.ts
const REQUEST_EVENT: &str = "local-api:request";
// discovery file in the app data directory, read by local tools to find port and token
const DISCOVERY_FILE: &str = "local-api.json";
const MAX_BODY_BYTES: u64 = 1024 * 1024;
const RESPONSE_TIMEOUT: Duration = Duration::from_secs(15);

struct Running {
    server: Arc<tiny_http::Server>,
    port: u16,
    token: String,
}

#[derive(Default)]
pub struct LocalApiState {
    running: Mutex<Option<Running>>,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<ApiResponse>>>>,
    next_id: Arc<AtomicU64>,
}

struct ApiResponse {
    status: u16,
    body: String,
}

#[derive(Clone, Serialize)]
struct ApiRequestEvent {
    id: u64,
    method: String,
    path: String,
    query: String,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalApiInfo {
    url: String,
    mcp_url: String,
    port: u16,
    discovery_file: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryFile<'a> {
    url: String,
    mcp_url: String,
    port: u16,
    token: &'a str,
    pid: u32,
}

fn discovery_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(DISCOVERY_FILE))
}

fn base_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

fn info(app: &AppHandle, port: u16) -> LocalApiInfo {
    LocalApiInfo {
        url: base_url(port),
        mcp_url: format!("{}/mcp", base_url(port)),
        port,
        discovery_file: discovery_path(app)
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
    }
}

fn write_discovery_file(app: &AppHandle, port: u16, token: &str) {
    let Some(path) = discovery_path(app) else { return };
    let content = DiscoveryFile {
        url: base_url(port),
        mcp_url: format!("{}/mcp", base_url(port)),
        port,
        token,
        pid: std::process::id(),
    };
    let result = serde_json::to_string_pretty(&content)
        .map_err(|e| e.to_string())
        .and_then(|json| {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            }
            std::fs::write(&path, json).map_err(|e| e.to_string())
        });
    if let Err(err) = result {
        log::warn!("Could not write {}: {err}", path.display());
    }
}

fn remove_discovery_file(app: &AppHandle) {
    if let Some(path) = discovery_path(app) {
        let _ = std::fs::remove_file(path);
    }
}

fn stop_running(app: &AppHandle, state: &LocalApiState) {
    let previous = state.running.lock().unwrap().take();
    if let Some(running) = previous {
        running.server.unblock();
        remove_discovery_file(app);
    }
}

/// Stops the server and removes the discovery file; called when the app exits.
pub fn shutdown(app: &AppHandle) {
    if let Some(state) = app.try_state::<LocalApiState>() {
        stop_running(app, &state);
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn header<'a>(request: &'a tiny_http::Request, name: &str) -> Option<&'a str> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn respond(request: tiny_http::Request, status: u16, body: String) {
    let mut response = tiny_http::Response::from_string(body).with_status_code(status);
    if let Ok(h) = tiny_http::Header::from_bytes("Content-Type", "application/json; charset=utf-8") {
        response.add_header(h);
    }
    if status == 401 {
        if let Ok(h) = tiny_http::Header::from_bytes("WWW-Authenticate", "Bearer") {
            response.add_header(h);
        }
    }
    let _ = request.respond(response);
}

fn error_body(message: &str) -> String {
    serde_json::json!({ "error": message }).to_string()
}

struct RequestContext {
    app: AppHandle,
    port: u16,
    token: String,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<ApiResponse>>>>,
    next_id: Arc<AtomicU64>,
}

fn handle_request(ctx: &RequestContext, mut request: tiny_http::Request) {
    // DNS rebinding: only accept requests addressed to the loopback host itself
    let host_ok = header(&request, "Host").is_some_and(|host| {
        host.eq_ignore_ascii_case(&format!("127.0.0.1:{}", ctx.port))
            || host.eq_ignore_ascii_case(&format!("localhost:{}", ctx.port))
    });
    if !host_ok {
        return respond(request, 403, error_body("invalid host"));
    }
    // browsers always send Origin on cross-site requests; local tools do not
    if header(&request, "Origin").is_some() {
        return respond(request, 403, error_body("browser requests are not allowed"));
    }

    let url = request.url().to_string();
    let (path, query) = match url.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (url.clone(), String::new()),
    };
    if path != "/mcp" && !path.starts_with("/api/") {
        return respond(request, 404, error_body("not found"));
    }

    let expected = format!("Bearer {}", ctx.token);
    let authorized = header(&request, "Authorization")
        .is_some_and(|value| constant_time_eq(value.trim().as_bytes(), expected.as_bytes()));
    if !authorized {
        return respond(request, 401, error_body("missing or invalid bearer token"));
    }

    let mut bytes = Vec::new();
    if let Err(err) = request
        .as_reader()
        .take(MAX_BODY_BYTES + 1)
        .read_to_end(&mut bytes)
    {
        return respond(request, 400, error_body(&format!("could not read body: {err}")));
    }
    if bytes.len() as u64 > MAX_BODY_BYTES {
        return respond(request, 413, error_body("request body too large"));
    }
    let Ok(body) = String::from_utf8(bytes) else {
        return respond(request, 400, error_body("request body is not UTF-8"));
    };

    let id = ctx.next_id.fetch_add(1, Ordering::SeqCst) + 1;
    let (tx, rx) = mpsc::channel();
    ctx.pending.lock().unwrap().insert(id, tx);

    let event = ApiRequestEvent {
        id,
        method: request.method().as_str().to_string(),
        path,
        query,
        body,
    };
    if ctx.app.emit_to(MAIN_WINDOW, REQUEST_EVENT, event).is_err() {
        ctx.pending.lock().unwrap().remove(&id);
        return respond(request, 503, error_body("Kanri is not ready"));
    }

    let answer = rx.recv_timeout(RESPONSE_TIMEOUT);
    ctx.pending.lock().unwrap().remove(&id);
    match answer {
        Ok(response) => respond(request, response.status, response.body),
        Err(_) => respond(request, 503, error_body("Kanri did not answer in time")),
    }
}

/// Starts the server on 127.0.0.1:port (restarts it when port or token changed) and writes the
/// discovery file. Called by the main window once its request listener is registered.
#[tauri::command]
pub fn local_api_start(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, LocalApiState>,
    port: u16,
    token: String,
) -> Result<LocalApiInfo, String> {
    if window.label() != MAIN_WINDOW {
        return Err("only the main window may start the local API".into());
    }
    if token.len() < 32 {
        return Err("token too short".into());
    }
    if port == 0 {
        return Err("invalid port".into());
    }

    {
        let running = state.running.lock().unwrap();
        if let Some(r) = running.as_ref() {
            if r.port == port && r.token == token {
                // a reloaded webview starts again: keep the server, refresh the discovery file
                write_discovery_file(&app, port, &token);
                return Ok(info(&app, port));
            }
        }
    }
    stop_running(&app, &state);

    let server = tiny_http::Server::http(("127.0.0.1", port))
        .map_err(|e| format!("could not listen on 127.0.0.1:{port}: {e}"))?;
    let server = Arc::new(server);

    let ctx = Arc::new(RequestContext {
        app: app.clone(),
        port,
        token: token.clone(),
        pending: state.pending.clone(),
        next_id: state.next_id.clone(),
    });
    let accept_server = server.clone();
    std::thread::Builder::new()
        .name("local-api".into())
        .spawn(move || {
            // ends when the server is unblocked (stop/restart)
            for request in accept_server.incoming_requests() {
                let ctx = ctx.clone();
                let _ = std::thread::Builder::new()
                    .name("local-api-request".into())
                    .spawn(move || handle_request(&ctx, request));
            }
        })
        .map_err(|e| format!("could not start the local API thread: {e}"))?;

    *state.running.lock().unwrap() = Some(Running {
        server,
        port,
        token: token.clone(),
    });
    write_discovery_file(&app, port, &token);
    Ok(info(&app, port))
}

#[tauri::command]
pub fn local_api_stop(app: AppHandle, window: WebviewWindow, state: State<'_, LocalApiState>) {
    if window.label() == MAIN_WINDOW {
        stop_running(&app, &state);
    }
}

/// The main window's answer to a `local-api:request` event.
#[tauri::command]
pub fn local_api_respond(
    window: WebviewWindow,
    state: State<'_, LocalApiState>,
    id: u64,
    status: u16,
    body: String,
) {
    if window.label() != MAIN_WINDOW {
        return;
    }
    if let Some(tx) = state.pending.lock().unwrap().remove(&id) {
        let _ = tx.send(ApiResponse { status, body });
    }
}
