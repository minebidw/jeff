//! The TypeScript <-> Rust command surface.
//!
//! Command names and payload shapes must stay in sync with
//! `src/shared/ipc.ts`. Keep the logic here thin: validation, delegation to
//! `wasm`/`os` modules, and serialization — nothing more.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::bridge::events::emit_app_event;
use crate::error::{Error, Result};
use crate::os::{fs, paths};
use crate::wasm::{engine as wasm_engine, runner};

/// Apps currently held in memory, keyed by app id.
pub struct AppRegistry {
    pub running: Mutex<HashMap<String, runner::RunningApp>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAppInfo {
    pub id: String,
    pub size_bytes: u64,
}

/// Health check used by the UI to detect a live backend.
#[tauri::command]
pub fn ping() -> &'static str {
    "pong"
}

/// Validate + persist a downloaded module.
///
/// Payment verification happens in the TypeScript blockchain module before
/// this command is invoked; production builds should additionally verify
/// settlement on-chain here before unlocking installation (see
/// docs/architecture.md).
#[tauri::command]
pub fn install_app(app: AppHandle, app_id: String, wasm_base64: String) -> Result<InstalledAppInfo> {
    paths::validate_app_id(&app_id)?;
    let bytes = decode_wasm_base64(&wasm_base64)?;
    runner::validate_module(wasm_engine::global_engine(), &bytes)?;
    let dir = fs::apps_dir(&app)?;
    let path = fs::write_app_module(&dir, &app_id, &bytes)?;
    emit_app_event(&app, &app_id, "installed", Some(&path.display().to_string()))?;
    Ok(InstalledAppInfo {
        id: app_id,
        size_bytes: bytes.len() as u64,
    })
}

#[tauri::command]
pub fn list_apps(app: AppHandle) -> Result<Vec<InstalledAppInfo>> {
    let dir = fs::apps_dir(&app)?;
    Ok(fs::list_installed(&dir)?
        .into_iter()
        .map(|(id, size_bytes)| InstalledAppInfo { id, size_bytes })
        .collect())
}

/// Compile and run an installed module inside a fresh sandboxed container.
///
/// Currently synchronous: the command returns once the module's `_start`
/// completes or traps. Preemptive cancellation via epoch interruption is
/// planned; see docs/architecture.md.
#[tauri::command]
pub fn start_app(app: AppHandle, registry: State<'_, AppRegistry>, app_id: String) -> Result<String> {
    paths::validate_app_id(&app_id)?;
    let dir = fs::apps_dir(&app)?;
    let bytes = fs::read_app_module(&dir, &app_id)?;
    let mut running = runner::spawn(wasm_engine::global_engine(), &bytes)?;
    let outcome = runner::start(&mut running)?;
    registry
        .running
        .lock()
        .expect("app registry mutex poisoned")
        .insert(app_id.clone(), running);
    emit_app_event(&app, &app_id, "started", Some(&outcome))?;
    Ok(outcome)
}

/// Drop a running app's container. The instance and its store are freed.
#[tauri::command]
pub fn stop_app(app: AppHandle, registry: State<'_, AppRegistry>, app_id: String) -> Result<String> {
    let removed = registry
        .running
        .lock()
        .expect("app registry mutex poisoned")
        .remove(&app_id);
    match removed {
        Some(_) => {
            emit_app_event(&app, &app_id, "stopped", None)?;
            Ok("stopped".to_string())
        }
        None => Err(Error::NotFound(app_id)),
    }
}

/// Stop (if running) and delete the module from disk.
#[tauri::command]
pub fn uninstall_app(app: AppHandle, registry: State<'_, AppRegistry>, app_id: String) -> Result<String> {
    paths::validate_app_id(&app_id)?;
    registry
        .running
        .lock()
        .expect("app registry mutex poisoned")
        .remove(&app_id);
    let dir = fs::apps_dir(&app)?;
    fs::remove_app(&dir, &app_id)?;
    emit_app_event(&app, &app_id, "uninstalled", None)?;
    Ok("uninstalled".to_string())
}

fn decode_wasm_base64(payload: &str) -> Result<Vec<u8>> {
    base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| Error::Base64(e.to_string()))
}
