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
use crate::os::{downloads, fs, install, paths};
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
    /// Folder installs: the recorded default entry module; absent otherwise.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry_point: Option<String>,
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
pub fn install_app(
    app: AppHandle,
    app_id: String,
    wasm_base64: String,
) -> Result<InstalledAppInfo> {
    paths::validate_app_id(&app_id)?;
    let bytes = decode_wasm_base64(&wasm_base64)?;
    runner::validate_module(wasm_engine::global_engine(), &bytes)?;
    let dir = fs::apps_dir(&app)?;
    let path = fs::write_app_module(&dir, &app_id, &bytes)?;
    emit_app_event(
        &app,
        &app_id,
        "installed",
        Some(&path.display().to_string()),
    )?;
    Ok(InstalledAppInfo {
        id: app_id,
        size_bytes: bytes.len() as u64,
        entry_point: None,
    })
}

/// List every installed app on disk (legacy modules and folder installs).
///
/// # Errors
/// - [`Error::Tauri`] / [`Error::Io`] if the apps dir cannot be resolved or
///   listed.
///
/// # Postconditions
/// - Entries are sorted by app id (see
///   `os::install::list_installed_packages`).
#[tauri::command]
pub fn list_apps(app: AppHandle) -> Result<Vec<InstalledAppInfo>> {
    let dir = fs::apps_dir(&app)?;
    Ok(install::list_installed_packages(&dir)?
        .into_iter()
        .map(|entry| InstalledAppInfo {
            id: entry.id,
            size_bytes: entry.size_bytes,
            entry_point: entry.entry_point,
        })
        .collect())
}

/// Install a fully staged package download into the app-folder layout.
///
/// Rust re-validates the journal, verifies every file is fully staged,
/// compile-checks every `wasm/*.wasm`, promotes the tree into
/// `<apps>/<id>/{wasm,shaders,assets,usr}`, records the entry point in
/// `app.json`, removes any legacy `<id>.wasm` module, and discards the
/// staging download. On failure the staging download is preserved so a retry
/// can resume it.
///
/// # Errors
/// - Identifier validation, journal validation, layout violations, incomplete
///   staging, wasm compile failures, or IO errors (see
///   `os::install::install_package_from_download`).
///
/// # Postconditions
/// - On success the app folder exists, the staging folder does not, and an
///   `installed` lifecycle event carrying the entry point has been emitted.
#[tauri::command]
pub fn install_package(
    app: AppHandle,
    app_id: String,
    package_cid: String,
) -> Result<InstalledAppInfo> {
    let downloads_dir = fs::downloads_dir(&app)?;
    let apps_dir = fs::apps_dir(&app)?;
    let metadata = install::install_package_from_download(
        wasm_engine::global_engine(),
        &downloads_dir,
        &apps_dir,
        &app_id,
        &package_cid,
    )?;
    emit_app_event(&app, &app_id, "installed", Some(&metadata.entry_point))?;
    Ok(InstalledAppInfo {
        id: app_id,
        size_bytes: metadata.total_bytes,
        entry_point: Some(metadata.entry_point),
    })
}

/// Compile and run an installed app inside a fresh sandboxed container.
///
/// Currently synchronous: the command returns once the entry module's
/// `_start` completes or traps. Preemptive cancellation via epoch
/// interruption is planned; see docs/architecture.md.
///
/// # Arguments
/// - `app_id`: Installed app id.
/// - `entry`: Optional app-folder-relative module path (`wasm/...`). When
///   omitted, folder installs use their recorded default entry point and
///   legacy single-module installs run `<id>.wasm`.
///
/// # Errors
/// - [`Error::InvalidAppId`] / [`Error::InvalidPath`] if identifiers fail
///   path validation.
/// - [`Error::NotFound`] if the app or the requested entry module is not
///   installed.
/// - [`Error::BadModule`] if the module lacks a `() -> ()` `_start`.
/// - [`Error::Wasm`] if compilation or execution fails (including fuel
///   exhaustion and memory-limit traps).
#[tauri::command]
pub fn start_app(
    app: AppHandle,
    registry: State<'_, AppRegistry>,
    app_id: String,
    entry: Option<String>,
) -> Result<String> {
    paths::validate_app_id(&app_id)?;
    let dir = fs::apps_dir(&app)?;
    let bytes = match entry {
        Some(rel) => install::read_entry_module(&dir, &app_id, &rel)?,
        None => match install::read_app_metadata(&dir, &app_id)? {
            Some(metadata) => install::read_entry_module(&dir, &app_id, &metadata.entry_point)?,
            None => fs::read_app_module(&dir, &app_id)?,
        },
    };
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
pub fn stop_app(
    app: AppHandle,
    registry: State<'_, AppRegistry>,
    app_id: String,
) -> Result<String> {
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
pub fn uninstall_app(
    app: AppHandle,
    registry: State<'_, AppRegistry>,
    app_id: String,
) -> Result<String> {
    paths::validate_app_id(&app_id)?;
    registry
        .running
        .lock()
        .expect("app registry mutex poisoned")
        .remove(&app_id);
    let dir = fs::apps_dir(&app)?;
    // Remove both install forms (a missing file/folder is success).
    fs::remove_app(&dir, &app_id)?;
    fs::remove_app_dir(&dir, &app_id)?;
    emit_app_event(&app, &app_id, "uninstalled", None)?;
    Ok("uninstalled".to_string())
}

fn decode_wasm_base64(payload: &str) -> Result<Vec<u8>> {
    base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|e| Error::Base64(e.to_string()))
}

/// Validate an app id before any download-staging work.
///
/// # Errors
/// - [`Error::InvalidAppId`] when the id is unsafe.
#[tauri::command]
pub fn begin_package_download(
    app: AppHandle,
    app_id: String,
    package_cid: String,
    inventory: downloads::PackageInventory,
) -> Result<downloads::PackageDownloadSnapshot> {
    paths::validate_app_id(&app_id)?;
    let dir = fs::downloads_dir(&app)?;
    fs::begin_package_download(&dir, &app_id, &inventory)?;
    fs::package_download_snapshot(
        &app_id,
        &package_cid,
        &inventory,
        &paths::package_download_path(&dir, &app_id, &package_cid)?,
    )
}

/// Read and reconcile one staged package from disk.
///
/// # Errors
/// - [`Error::NotFound`] when its journal is absent; validation/IO errors per
///   `os::fs::read_package_download_snapshot`.
#[tauri::command]
pub fn read_package_download(
    app: AppHandle,
    app_id: String,
    package_cid: String,
) -> Result<downloads::PackageDownloadSnapshot> {
    paths::validate_app_id(&app_id)?;
    let dir = fs::downloads_dir(&app)?;
    fs::read_package_download_snapshot(&dir, &app_id, &package_cid)
}

/// List and reconcile every readable staged download.
///
/// # Errors
/// - [`Error::Io`] when the staging root cannot be listed.
#[tauri::command]
pub fn list_package_downloads(app: AppHandle) -> Result<Vec<downloads::PackageDownloadSnapshot>> {
    let dir = fs::downloads_dir(&app)?;
    fs::list_package_download_snapshots(&dir)
}

/// Append one decoded chunk at an explicit offset of a staged file.
///
/// The base64 payload is decoded and size-bounded before any filesystem work.
///
/// # Errors
/// - [`Error::Base64`] for invalid standard base64.
/// - [`Error::InvalidDownload`] for empty/oversized chunks.
/// - Conflict/IO errors per `os::fs::write_package_chunk`.
#[tauri::command]
pub fn append_package_chunk(
    app: AppHandle,
    app_id: String,
    package_cid: String,
    path: String,
    offset: u64,
    chunk_base64: String,
) -> Result<downloads::PackageChunkWriteResult> {
    paths::validate_app_id(&app_id)?;
    paths::validate_package_cid(&package_cid)?;
    const MAX_ENCODED_CHUNK_BYTES: usize = downloads::MAX_CHUNK_BYTES.div_ceil(3) * 4;
    if chunk_base64.len() > MAX_ENCODED_CHUNK_BYTES {
        return Err(Error::InvalidDownload(format!(
            "chunk exceeds {} decoded bytes",
            downloads::MAX_CHUNK_BYTES
        )));
    }
    let bytes = decode_wasm_base64(&chunk_base64)?;
    downloads::validate_chunk_size(&bytes)?;
    let dir = fs::downloads_dir(&app)?;
    let inventory = fs::read_package_inventory(&dir, &app_id, &package_cid)?;
    let persisted = fs::write_package_chunk(&dir, &app_id, &inventory, &path, offset, &bytes)?;
    Ok(downloads::PackageChunkWriteResult {
        path,
        persisted_bytes: persisted,
    })
}

/// Promote a fully written `.part` file to its final staged name.
///
/// # Returns
/// The refreshed snapshot after promotion.
///
/// # Errors
/// - Validation/conflict errors per `os::fs::complete_package_file`.
#[tauri::command]
pub fn complete_package_file(
    app: AppHandle,
    app_id: String,
    package_cid: String,
    path: String,
) -> Result<downloads::PackageDownloadSnapshot> {
    paths::validate_app_id(&app_id)?;
    paths::validate_package_cid(&package_cid)?;
    let dir = fs::downloads_dir(&app)?;
    let inventory = fs::read_package_inventory(&dir, &app_id, &package_cid)?;
    fs::complete_package_file(&dir, &app_id, &inventory, &path)?;
    let download_dir = paths::package_download_path(&dir, &app_id, &package_cid)?;
    fs::package_download_snapshot(&app_id, &package_cid, &inventory, &download_dir)
}

/// Delete one staged package, including its journal and fragments.
///
/// # Returns
/// The literal `"discarded"`.
///
/// # Errors
/// - [`Error::InvalidAppId`]/[`Error::InvalidPath`] for unsafe identifiers.
/// - [`Error::Io`] if an existing staging folder cannot be removed.
#[tauri::command]
pub fn discard_package_download(
    app: AppHandle,
    app_id: String,
    package_cid: String,
) -> Result<String> {
    paths::validate_app_id(&app_id)?;
    paths::validate_package_cid(&package_cid)?;
    let dir = fs::downloads_dir(&app)?;
    fs::discard_package_download(&dir, &app_id, &package_cid)?;
    Ok("discarded".to_string())
}
