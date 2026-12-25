// Local LLM — Tauri 2 backend.
//
// Responsibilities beyond the standard webview shell:
//  1. A LAN WebSocket *relay server* (`start_relay` / `stop_relay` / `relay_send`).
//     The Windows app loads a model with WebLLM in its webview; Android clients
//     connect here over Wi-Fi (after scanning a QR code containing ip+port+token)
//     and the chat frames are bridged to/from the webview through Tauri events:
//
//       Android --chat--> Rust WS server --event relay://incoming--> webview (WebLLM)
//       Android <--token-- Rust WS server <--invoke relay_send------ webview (tokens)
//
//     The token is generated per pairing session and required as a WebSocket
//     query parameter, so only devices that scanned the current QR can connect.
//
//  2. QR code scanning on Android via tauri-plugin-barcode-scanner.

use std::collections::HashMap;
use std::net::UdpSocket;
use std::sync::{Arc, Mutex};

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::handshake::server::Request;
use tokio_tungstenite::tungstenite::http::Response;
use tokio_tungstenite::tungstenite::Message;

const PREFERRED_PORT: u16 = 54321;

type SessionTx = mpsc::UnboundedSender<String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelayInfo {
    pub ip: String,
    pub port: u16,
    pub token: String,
}

#[derive(Default)]
struct ServerSlot {
    info: Option<RelayInfo>,
    task: Option<tokio::task::JoinHandle<()>>,
}

pub struct RelayState {
    sessions: Arc<Mutex<HashMap<String, SessionTx>>>,
    server: Mutex<ServerSlot>,
}

impl Default for RelayState {
    fn default() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            server: Mutex::new(ServerSlot::default()),
        }
    }
}

/// Best-effort LAN IP of this machine (the address a phone on the same Wi-Fi can reach).
fn local_ip() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    socket.local_addr().ok().map(|a| a.ip().to_string())
}

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    let query = query?;
    for pair in query.split('&') {
        let mut it = pair.splitn(2, '=');
        if let (Some(k), Some(v)) = (it.next(), it.next()) {
            if k == key {
                return Some(v.to_string());
            }
        }
    }
    None
}

#[tauri::command]
async fn start_relay(app: AppHandle, state: State<'_, RelayState>) -> Result<RelayInfo, String> {
    {
        let slot = state.server.lock().map_err(|e| e.to_string())?;
        if let Some(info) = &slot.info {
            return Ok(info.clone());
        }
    }

    let token = uuid::Uuid::new_v4().simple().to_string();
    let listener = match TcpListener::bind(("0.0.0.0", PREFERRED_PORT)).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind(("0.0.0.0", 0))
            .await
            .map_err(|e| format!("Could not open a local port: {e}"))?,
    };
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let ip = local_ip().unwrap_or_else(|| "127.0.0.1".to_string());
    let info = RelayInfo {
        ip: ip.clone(),
        port,
        token: token.clone(),
    };

    let sessions = state.sessions.clone();
    let expected_token = token.clone();
    let task = tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, _addr)) => {
                    let app = app.clone();
                    let sessions = sessions.clone();
                    let token = expected_token.clone();
                    tokio::spawn(handle_connection(stream, app, sessions, token));
                }
                Err(_) => break,
            }
        }
    });

    let mut slot = state.server.lock().map_err(|e| e.to_string())?;
    slot.task = Some(task);
    slot.info = Some(info.clone());
    Ok(info)
}

#[tauri::command]
async fn stop_relay(state: State<'_, RelayState>) -> Result<(), String> {
    let mut slot = state.server.lock().map_err(|e| e.to_string())?;
    if let Some(task) = slot.task.take() {
        task.abort();
    }
    slot.info = None;
    drop(slot);
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.clear();
    }
    Ok(())
}

#[tauri::command]
async fn relay_send(
    state: State<'_, RelayState>,
    session_id: String,
    request_id: String,
    kind: String,
    delta: Option<String>,
    text: Option<String>,
    message: Option<String>,
) -> Result<(), String> {
    let mut frame = json!({ "type": kind, "id": request_id });
    if let Some(delta) = delta {
        frame["delta"] = Value::String(delta);
    }
    if let Some(text) = text {
        frame["text"] = Value::String(text);
    }
    if let Some(message) = message {
        frame["message"] = Value::String(message);
    }
    let sender = {
        let sessions = state.sessions.lock().map_err(|e| e.to_string())?;
        sessions.get(&session_id).cloned()
    };
    match sender {
        Some(tx) => tx
            .send(frame.to_string())
            .map_err(|_| "Android client disconnected".to_string()),
        None => Err("Unknown relay session".to_string()),
    }
}

async fn handle_connection(
    stream: tokio::net::TcpStream,
    app: AppHandle,
    sessions: Arc<Mutex<HashMap<String, SessionTx>>>,
    expected_token: String,
) {
    let session_id = uuid::Uuid::new_v4().simple().to_string();

    // Validate the pairing token during the WebSocket handshake.
    // tungstenite 0.24's Callback is FnOnce(&Request, Response) -> Result<...>.
    let ws = match tokio_tungstenite::accept_hdr_async(
        stream,
        move |req: &Request, resp: Response<()>| {
            let provided = query_param(req.uri().query(), "token");
            if provided.as_deref() == Some(expected_token.as_str()) {
                Ok(resp)
            } else {
                Err(Response::builder()
                    .status(401)
                    .body(Some("Unauthorized".to_string()))
                    .expect("valid response builder"))
            }
        },
    )
    .await
    {
        Ok(ws) => ws,
        Err(_) => return,
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    if let Ok(mut map) = sessions.lock() {
        map.insert(session_id.clone(), tx.clone());
    }

    let (mut sink, mut stream) = ws.split();

    // Writer: relay frames queued by the `relay_send` command -> socket.
    let writer = tokio::spawn(async move {
        while let Some(text) = rx.recv().await {
            if sink.send(Message::Text(text.into())).await.is_err() {
                break;
            }
        }
    });

    // Reader: socket -> webview events.
    while let Some(next) = stream.next().await {
        let msg = match next {
            Ok(m) => m,
            Err(_) => break,
        };
        match msg {
            Message::Text(text) => {
                let value: Value = match serde_json::from_str(&text.to_string()) {
                    Ok(v) => v,
                    Err(_) => continue,
                };
                match value.get("type").and_then(Value::as_str) {
                    Some("chat") => {
                        let payload = json!({
                            "sessionId": session_id,
                            "requestId": value.get("id").cloned().unwrap_or(Value::Null),
                            "messages": value.get("messages").cloned().unwrap_or(json!([])),
                            "opts": value.get("opts").cloned().unwrap_or(json!({})),
                        });
                        let _ = app.emit("relay://incoming", payload);
                    }
                    Some("interrupt") => {
                        let _ = app.emit(
                            "relay://interrupt",
                            json!({ "sessionId": session_id }),
                        );
                    }
                    Some("ping") => {
                        let _ = tx.send(json!({ "type": "pong" }).to_string());
                    }
                    _ => {}
                }
            }
            Message::Ping(_) => {
                // tungstenite queues protocol-level pong replies automatically.
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    if let Ok(mut map) = sessions.lock() {
        map.remove(&session_id);
    }
    writer.abort();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    // The barcode-scanner crate is `#![cfg(mobile)]` (empty on desktop), so
    // `init()` only exists when building for Android/iOS.
    #[cfg(mobile)]
    {
        builder = builder.plugin(tauri_plugin_barcode_scanner::init());
    }
    builder
        .manage(RelayState::default())
        .invoke_handler(tauri::generate_handler![
            start_relay,
            stop_relay,
            relay_send
        ])
        .setup(|_app| Ok(()))
        .run(tauri::generate_context!())
        .expect("error while running Local LLM");
}
