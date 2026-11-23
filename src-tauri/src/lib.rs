//! jeff's Rust core.
//!
//! Deliberately small: TypeScript owns the application logic; Rust only
//! provides three thin boundaries —
//! - `bridge`  : this app's TypeScript (Tauri commands + events)
//! - `wasm`    : third-party WASM apps (Wasmtime engine + sandbox)
//! - `os`      : the operating system (filesystem layout, path validation)

mod bridge;
mod error;
mod os;
mod wasm;

use std::collections::HashMap;
use std::sync::Mutex;

use bridge::commands::AppRegistry;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppRegistry {
            running: Mutex::new(HashMap::new()),
        })
        .invoke_handler(tauri::generate_handler![
            bridge::commands::ping,
            bridge::commands::install_app,
            bridge::commands::list_apps,
            bridge::commands::start_app,
            bridge::commands::stop_app,
            bridge::commands::uninstall_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
