mod hub;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .manage(hub::HubState::default())
        .invoke_handler(tauri::generate_handler![
            hub::hub_start,
            hub::hub_stop,
            hub::hub_running,
            hub::lan_ip,
            hub::discover_hub,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
