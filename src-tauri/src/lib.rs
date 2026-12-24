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
            bridge::commands::install_package,
            bridge::commands::list_apps,
            bridge::commands::start_app,
            bridge::commands::stop_app,
            bridge::commands::uninstall_app,
            bridge::commands::begin_package_download,
            bridge::commands::read_package_download,
            bridge::commands::list_package_downloads,
            bridge::commands::append_package_chunk,
            bridge::commands::complete_package_file,
            bridge::commands::discard_package_download,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
