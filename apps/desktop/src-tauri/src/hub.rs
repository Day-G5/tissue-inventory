// Embedded LAN sync hub.
//
// When a device is designated the hub, the app runs a small HTTP server on the
// local network so other shop devices can sync to it with no internet. This
// first increment serves only /health (plus CORS/OPTIONS) to prove that an
// in-app server is reachable from another PC through the Windows firewall.
// The full sync endpoints (/sync/push, /sync/pull) land in the next increment.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

struct Hub {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct HubState(pub Mutex<Option<Hub>>);

fn cors_headers() -> Vec<tiny_http::Header> {
    vec![
        tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap(),
        tiny_http::Header::from_bytes(&b"Access-Control-Allow-Origin"[..], &b"*"[..]).unwrap(),
        tiny_http::Header::from_bytes(&b"Access-Control-Allow-Headers"[..], &b"Content-Type, Authorization"[..]).unwrap(),
        tiny_http::Header::from_bytes(&b"Access-Control-Allow-Methods"[..], &b"GET, POST, OPTIONS"[..]).unwrap(),
    ]
}

fn respond(req: tiny_http::Request, code: u16, body: &str) {
    let mut resp = tiny_http::Response::from_string(body).with_status_code(code);
    for h in cors_headers() {
        resp.add_header(h);
    }
    let _ = req.respond(resp);
}

fn handle(req: tiny_http::Request) {
    // Preflight
    if req.method() == &tiny_http::Method::Options {
        respond(req, 204, "");
        return;
    }
    let url = req.url().split('?').next().unwrap_or("").to_string();
    match url.as_str() {
        "/health" => respond(req, 200, r#"{"ok":true,"service":"tissue-hub"}"#),
        _ => respond(req, 404, r#"{"error":"not_found"}"#),
    }
}

pub fn lan_ip_string() -> String {
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

#[tauri::command]
pub fn lan_ip() -> String {
    lan_ip_string()
}

#[tauri::command]
pub fn hub_running(state: tauri::State<HubState>) -> bool {
    state.0.lock().map(|g| g.is_some()).unwrap_or(false)
}

#[tauri::command]
pub fn hub_start(state: tauri::State<HubState>, port: u16) -> Result<String, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_some() {
        return Ok(format!("http://{}:{}", lan_ip_string(), port));
    }
    let server = tiny_http::Server::http(("0.0.0.0", port)).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let handle = std::thread::spawn(move || loop {
        if stop_thread.load(Ordering::Relaxed) {
            break;
        }
        match server.recv_timeout(Duration::from_millis(500)) {
            Ok(Some(req)) => handle(req),
            Ok(None) => continue,
            Err(_) => break,
        }
    });
    *guard = Some(Hub { stop, handle: Some(handle) });
    Ok(format!("http://{}:{}", lan_ip_string(), port))
}

#[tauri::command]
pub fn hub_stop(state: tauri::State<HubState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut hub) = guard.take() {
        hub.stop.store(true, Ordering::Relaxed);
        if let Some(h) = hub.handle.take() {
            let _ = h.join();
        }
    }
    Ok(())
}
