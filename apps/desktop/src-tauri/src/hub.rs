// Embedded LAN sync hub.
//
// A designated device runs this HTTP server so other shop devices can sync over
// the local network with no internet. It serves the same protocol as the cloud
// Worker (/health, /sync/push, /sync/pull) against the hub device's own SQLite
// database (passed in by absolute path, so it IS the shared store). The hub
// bumps qty_on_hand only when a movement row is newly inserted, matching the
// clients, so stock is applied exactly once everywhere.

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

// mDNS service type used to advertise/discover the shop hub on the LAN.
const SERVICE_TYPE: &str = "_tissue-hub._tcp.local.";

struct Hub {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    mdns: Option<ServiceDaemon>,
}

#[derive(Default)]
pub struct HubState(pub Mutex<Option<Hub>>);

// ---- small JSON field helpers ----
fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn os(v: &Value, k: &str) -> Option<String> { v.get(k).and_then(|x| x.as_str()).map(|x| x.to_string()) }
fn i(v: &Value, k: &str) -> i64 { v.get(k).and_then(|x| x.as_i64()).unwrap_or(0) }
fn oi(v: &Value, k: &str) -> Option<i64> {
    match v.get(k) { Some(x) if !x.is_null() => x.as_i64(), _ => None }
}

fn now_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}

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

fn authorized(req: &tiny_http::Request, token: &str) -> bool {
    req.headers().iter().any(|h| {
        h.field.equiv("Authorization") && h.value.as_str().trim_start_matches("Bearer ").trim() == token
    })
}

// Dependency order for applying a push batch: a row is applied only after the
// rows it references. This makes a single batch self-consistent (e.g. an order
// before its order_items and sale movements) no matter what order the client's
// outbox happened to send them in.
fn entity_rank(entity: &str) -> usize {
    match entity {
        "user" => 0,
        "product" => 1,
        "order" => 2,
        "order_item" => 3,
        "stock_movement" => 4,
        "order_payment" => 5,
        "audit" => 6,
        _ => 9,
    }
}

// Apply one event inside its own SAVEPOINT so a single failure (e.g. a FK
// violation) is isolated and rolled back without aborting the whole batch.
// Returns how many rows the event actually changed (0 = already present / older).
fn apply_one(conn: &Connection, idx: usize, entity: &str, d: &Value) -> rusqlite::Result<i64> {
    let sp = format!("ev{idx}");
    conn.execute_batch(&format!("SAVEPOINT {sp}"))?;
    match apply_event(conn, entity, d) {
        Ok(n) => {
            conn.execute_batch(&format!("RELEASE {sp}"))?;
            Ok(n)
        }
        Err(e) => {
            let _ = conn.execute_batch(&format!("ROLLBACK TO {sp}; RELEASE {sp}"));
            Err(e)
        }
    }
}

// Relay a freshly-applied LAN event into this device's own outbox so the hub's
// cloud sync loop forwards it upstream. LAN clients write straight into the hub
// DB (not the hub's outbox), so without this their data would never reach the
// cloud. INSERT OR REPLACE carries the latest payload for a re-sent row.
fn relay_to_outbox(conn: &Connection, entity: &str, d: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO sync_outbox (id, entity, payload, created_at, attempts) VALUES (?1,?2,?3,?4,0)",
        params![s(d, "id"), entity, d.to_string(), now_iso()],
    )?;
    Ok(())
}

// Apply one push event to the hub DB (mirrors the cloud Worker's insertEvent).
// Returns the number of rows changed by the primary insert/upsert.
fn apply_event(conn: &Connection, entity: &str, d: &Value) -> rusqlite::Result<i64> {
    let changed = match entity {
        "user" => conn.execute(
            "INSERT INTO users (id, location_id, full_name, username, role, pin_hash, active, can_approve, can_stock, created_at, updated_at) \
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11) \
             ON CONFLICT(id) DO UPDATE SET full_name=excluded.full_name, username=excluded.username, role=excluded.role, \
             pin_hash=excluded.pin_hash, active=excluded.active, can_approve=excluded.can_approve, can_stock=excluded.can_stock, updated_at=excluded.updated_at \
             WHERE excluded.updated_at > users.updated_at",
            params![s(d,"id"), s(d,"location_id"), s(d,"full_name"), s(d,"username"), s(d,"role"), s(d,"pin_hash"), i(d,"active"), i(d,"can_approve"), i(d,"can_stock"), s(d,"created_at"), s(d,"updated_at")],
        )?,
        "product" => conn.execute(
            "INSERT INTO products (id, location_id, name, category, sku, brand, item_code, barcode, unit_in_bundle, vat_rate_bps, cost_price_kobo, sell_price_kobo, low_stock_level, qty_on_hand, active, created_at, updated_at) \
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,0,?14,?15,?16) \
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, sku=excluded.sku, \
             brand=excluded.brand, item_code=excluded.item_code, barcode=excluded.barcode, unit_in_bundle=excluded.unit_in_bundle, \
             vat_rate_bps=excluded.vat_rate_bps, cost_price_kobo=excluded.cost_price_kobo, \
             sell_price_kobo=excluded.sell_price_kobo, low_stock_level=excluded.low_stock_level, active=excluded.active, updated_at=excluded.updated_at \
             WHERE excluded.updated_at > products.updated_at",
            params![s(d,"id"), s(d,"location_id"), s(d,"name"), os(d,"category"), os(d,"sku"), os(d,"brand"), os(d,"item_code"), os(d,"barcode"), oi(d,"unit_in_bundle"), i(d,"vat_rate_bps"), i(d,"cost_price_kobo"), i(d,"sell_price_kobo"), i(d,"low_stock_level"), i(d,"active"), s(d,"created_at"), s(d,"updated_at")],
        )?,
        "order" => conn.execute(
            "INSERT INTO orders (id, location_id, order_no, customer_name, customer_phone, is_credit, user_id, status, subtotal_ex_vat_kobo, vat_kobo, total_kobo, payment_method, note, created_at, released_at, released_by, updated_at) \
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17) \
             ON CONFLICT(id) DO UPDATE SET status=excluded.status, customer_name=excluded.customer_name, \
             customer_phone=excluded.customer_phone, is_credit=excluded.is_credit, \
             payment_method=excluded.payment_method, note=excluded.note, released_at=excluded.released_at, \
             released_by=excluded.released_by, updated_at=excluded.updated_at \
             WHERE (orders.status = 'pending' AND excluded.status <> 'pending') \
             OR (excluded.updated_at > orders.updated_at AND NOT (excluded.status = 'pending' AND orders.status <> 'pending'))",
            params![s(d,"id"), s(d,"location_id"), s(d,"order_no"), os(d,"customer_name"), os(d,"customer_phone"), i(d,"is_credit"), s(d,"user_id"), s(d,"status"), i(d,"subtotal_ex_vat_kobo"), i(d,"vat_kobo"), i(d,"total_kobo"), os(d,"payment_method"), os(d,"note"), s(d,"created_at"), os(d,"released_at"), os(d,"released_by"), s(d,"updated_at")],
        )?,
        "order_item" => conn.execute(
            "INSERT OR IGNORE INTO order_items (id, order_id, product_id, qty, unit_price_kobo, line_total_kobo) VALUES (?1,?2,?3,?4,?5,?6)",
            params![s(d,"id"), s(d,"order_id"), s(d,"product_id"), i(d,"qty"), i(d,"unit_price_kobo"), i(d,"line_total_kobo")],
        )?,
        "stock_movement" => {
            let changed = conn.execute(
                "INSERT OR IGNORE INTO stock_movements (id, location_id, product_id, type, qty_delta, unit_cost_kobo, reason, order_id, user_id, created_at) \
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![s(d,"id"), s(d,"location_id"), s(d,"product_id"), s(d,"type"), i(d,"qty_delta"), oi(d,"unit_cost_kobo"), os(d,"reason"), os(d,"order_id"), s(d,"user_id"), s(d,"created_at")],
            )?;
            if changed > 0 {
                conn.execute(
                    "UPDATE products SET qty_on_hand = qty_on_hand + ?1 WHERE id = ?2",
                    params![i(d,"qty_delta"), s(d,"product_id")],
                )?;
            }
            changed
        }
        "order_payment" => conn.execute(
            "INSERT OR IGNORE INTO order_payments (id, location_id, order_id, amount_kobo, method, user_id, note, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![s(d,"id"), s(d,"location_id"), s(d,"order_id"), i(d,"amount_kobo"), s(d,"method"), s(d,"user_id"), os(d,"note"), s(d,"created_at")],
        )?,
        "audit" => conn.execute(
            "INSERT OR IGNORE INTO audit_log (id, location_id, user_id, action, entity, detail, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![s(d,"id"), s(d,"location_id"), os(d,"user_id"), s(d,"action"), os(d,"entity"), os(d,"detail"), s(d,"created_at")],
        )?,
        _ => 0,
    };
    Ok(changed as i64)
}

fn process_push(conn: &Connection, body: &str) -> String {
    let parsed: Value = match serde_json::from_str(body) {
        Ok(v) => v,
        Err(e) => return json!({ "accepted": [], "rejected": [], "error": e.to_string() }).to_string(),
    };
    let mut accepted: Vec<String> = Vec::new();
    let mut rejected: Vec<Value> = Vec::new();

    // Collect, then sort into dependency order (users/products before the rows
    // that reference them). Stable sort keeps the original order within a rank.
    let mut items: Vec<(usize, String, Value, String)> = Vec::new();
    if let Some(events) = parsed.get("events").and_then(|e| e.as_array()) {
        for ev in events {
            let entity = ev.get("entity").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let data = ev.get("data").cloned().unwrap_or(Value::Null);
            let id = s(&data, "id");
            items.push((entity_rank(&entity), entity, data, id));
        }
    }
    items.sort_by_key(|(rank, _, _, _)| *rank);

    // One transaction for the whole batch: atomic, and a single short write-lock
    // window so the hub doesn't fight the hub device's own app for the file
    // ('database is locked'). Per-event SAVEPOINTs isolate individual failures.
    let _ = conn.execute_batch("BEGIN IMMEDIATE");
    for (idx, (_, entity, data, id)) in items.iter().enumerate() {
        match apply_one(conn, idx, entity, data) {
            Ok(changed) => {
                // Forward genuinely-new rows to the cloud via this device's outbox.
                if changed > 0 {
                    let _ = relay_to_outbox(conn, entity, data);
                }
                accepted.push(id.clone());
            }
            Err(e) => rejected.push(json!({ "id": id, "reason": e.to_string() })),
        }
    }
    let _ = conn.execute_batch("COMMIT");

    json!({ "accepted": accepted, "rejected": rejected }).to_string()
}

fn rows_to_json(conn: &Connection, sql: &str, since: &str) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let cols: Vec<String> = stmt.column_names().iter().map(|c| c.to_string()).collect();
    let mapped = stmt.query_map(params![since], |row| {
        let mut obj = Map::new();
        for (idx, name) in cols.iter().enumerate() {
            let v = match row.get_ref(idx)? {
                rusqlite::types::ValueRef::Null => Value::Null,
                rusqlite::types::ValueRef::Integer(n) => Value::from(n),
                rusqlite::types::ValueRef::Real(f) => Value::from(f),
                rusqlite::types::ValueRef::Text(t) => Value::from(String::from_utf8_lossy(t).into_owned()),
                rusqlite::types::ValueRef::Blob(_) => Value::Null,
            };
            obj.insert(name.clone(), v);
        }
        Ok(Value::Object(obj))
    })?;
    let mut out = Vec::new();
    for r in mapped {
        out.push(r?);
    }
    Ok(out)
}

fn process_pull(conn: &Connection, since: &str) -> String {
    let products = rows_to_json(conn, "SELECT * FROM products WHERE updated_at > ?1", since).unwrap_or_default();
    let users = rows_to_json(conn, "SELECT * FROM users WHERE updated_at > ?1", since).unwrap_or_default();
    let orders = rows_to_json(conn, "SELECT * FROM orders WHERE updated_at > ?1", since).unwrap_or_default();
    let order_items = rows_to_json(conn, "SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.updated_at > ?1", since).unwrap_or_default();
    let movements = rows_to_json(conn, "SELECT * FROM stock_movements WHERE created_at > ?1", since).unwrap_or_default();
    let payments = rows_to_json(conn, "SELECT * FROM order_payments WHERE created_at > ?1", since).unwrap_or_default();
    json!({
        "products": products,
        "users": users,
        "orders": orders,
        "order_items": order_items,
        "stock_movements": movements,
        "order_payments": payments,
        "server_time": now_iso(),
    })
    .to_string()
}

fn handle(mut req: tiny_http::Request, conn: &Connection, token: &str) {
    if req.method() == &tiny_http::Method::Options {
        respond(req, 204, "");
        return;
    }
    let path = req.url().split('?').next().unwrap_or("").to_string();
    let query = req.url().splitn(2, '?').nth(1).unwrap_or("").to_string();

    if path == "/health" {
        respond(req, 200, r#"{"ok":true,"service":"tissue-hub"}"#);
        return;
    }

    // Everything else needs the device token.
    if !authorized(&req, token) {
        respond(req, 401, r#"{"error":"unauthorized_device"}"#);
        return;
    }

    match (req.method().clone(), path.as_str()) {
        (tiny_http::Method::Post, "/sync/push") => {
            let mut body = String::new();
            let _ = req.as_reader().read_to_string(&mut body);
            let out = process_push(conn, &body);
            respond(req, 200, &out);
        }
        (tiny_http::Method::Get, "/sync/pull") => {
            let since = query
                .split('&')
                .find_map(|kv| kv.strip_prefix("since="))
                .map(|v| urldecode(v))
                .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string());
            let out = process_pull(conn, &since);
            respond(req, 200, &out);
        }
        _ => respond(req, 404, r#"{"error":"not_found"}"#),
    }
}

// Minimal percent-decoding for the `since` timestamp (handles %3A etc.).
fn urldecode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut idx = 0;
    while idx < bytes.len() {
        match bytes[idx] {
            b'%' if idx + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[idx + 1..idx + 3]).unwrap_or("");
                if let Ok(b) = u8::from_str_radix(hex, 16) {
                    out.push(b);
                    idx += 3;
                } else {
                    out.push(bytes[idx]);
                    idx += 1;
                }
            }
            b'+' => { out.push(b' '); idx += 1; }
            c => { out.push(c); idx += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn lan_ip_string() -> String {
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

// Advertise this hub on the LAN so clients can find it by service, not by a typed
// IP (which survives a router/IP change). Best-effort: a failure is non-fatal.
fn start_advertise(port: u16) -> Option<ServiceDaemon> {
    let daemon = ServiceDaemon::new().ok()?;
    let ip = lan_ip_string();
    let instance = "timsur-hub";
    let host_name = format!("{instance}.local.");
    let props: [(&str, &str); 1] = [("port", "8787")];
    match ServiceInfo::new(SERVICE_TYPE, instance, &host_name, ip.as_str(), port, &props[..]) {
        Ok(info) => {
            let _ = daemon.register(info);
            Some(daemon)
        }
        Err(_) => None,
    }
}

// Browse the LAN for an advertised hub; return "http://ip:port" or "" if none.
#[tauri::command]
pub fn discover_hub(timeout_ms: u64) -> Result<String, String> {
    let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
    let receiver = daemon.browse(SERVICE_TYPE).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(500));
    let mut found = String::new();
    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match receiver.recv_timeout(remaining) {
            Ok(ServiceEvent::ServiceResolved(info)) => {
                if let Some(ip) = info.get_addresses().iter().find(|a| !a.is_loopback()) {
                    found = format!("http://{}:{}", ip, info.get_port());
                    break;
                }
            }
            Ok(_) => continue,
            Err(_) => break,
        }
    }
    let _ = daemon.shutdown();
    Ok(found)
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
pub fn hub_start(state: tauri::State<HubState>, port: u16, db_path: String, token: String) -> Result<String, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if guard.is_some() {
        return Ok(format!("http://{}:{}", lan_ip_string(), port));
    }
    // Open the SAME database file the app uses; WAL + busy_timeout let the app
    // (sqlx) and the hub (rusqlite) share it safely.
    let conn = Connection::open(&db_path).map_err(|e| format!("open db: {e}"))?;
    conn.busy_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())?;
    let _ = conn.pragma_update(None, "journal_mode", "WAL");
    let _ = conn.pragma_update(None, "foreign_keys", "ON");

    let server = tiny_http::Server::http(("0.0.0.0", port)).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let handle = std::thread::spawn(move || loop {
        if stop_thread.load(Ordering::Relaxed) {
            break;
        }
        match server.recv_timeout(Duration::from_millis(500)) {
            Ok(Some(req)) => handle(req, &conn, &token),
            Ok(None) => continue,
            Err(_) => break,
        }
    });
    let mdns = start_advertise(port);
    *guard = Some(Hub { stop, handle: Some(handle), mdns });
    Ok(format!("http://{}:{}", lan_ip_string(), port))
}

#[tauri::command]
pub fn hub_stop(state: tauri::State<HubState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut hub) = guard.take() {
        if let Some(d) = hub.mdns.take() {
            let _ = d.shutdown();
        }
        hub.stop.store(true, Ordering::Relaxed);
        if let Some(h) = hub.handle.take() {
            let _ = h.join();
        }
    }
    Ok(())
}
