//! All operating-system filesystem access lives here — no other Rust module
//! touches the disk directly.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::Manager;

use super::paths;
use crate::error::{Error, Result};

/// `<app data dir>/apps` — the single directory holding third-party modules.
pub fn apps_dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_data_dir()?.join("apps");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn write_app_module(dir: &Path, app_id: &str, bytes: &[u8]) -> Result<PathBuf> {
    let path = paths::app_wasm_path(dir, app_id)?;
    fs::write(&path, bytes)?;
    Ok(path)
}

pub fn read_app_module(dir: &Path, app_id: &str) -> Result<Vec<u8>> {
    let path = paths::app_wasm_path(dir, app_id)?;
    if !path.is_file() {
        return Err(Error::NotFound(path.display().to_string()));
    }
    Ok(fs::read(&path)?)
}

/// Installed apps as `(app_id, size_bytes)` pairs.
pub fn list_installed(dir: &Path) -> Result<Vec<(String, u64)>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("wasm") {
            continue;
        }
        let id = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_string();
        if id.is_empty() {
            continue;
        }
        let size = entry.metadata()?.len();
        out.push((id, size));
    }
    out.sort();
    Ok(out)
}

pub fn remove_app(dir: &Path, app_id: &str) -> Result<()> {
    let path = paths::app_wasm_path(dir, app_id)?;
    if path.is_file() {
        fs::remove_file(&path)?;
    }
    Ok(())
}
