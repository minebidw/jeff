//! Lifecycle events pushed from Rust to the UI over Tauri's event channel.

use serde_json::json;
use tauri::{AppHandle, Emitter};

use crate::error::Result;

/// Event name the UI subscribes to for app lifecycle updates.
pub const APP_EVENT: &str = "app://lifecycle";

pub fn emit_app_event(
    app: &AppHandle,
    app_id: &str,
    event: &str,
    detail: Option<&str>,
) -> Result<()> {
    app.emit(
        APP_EVENT,
        json!({ "appId": app_id, "event": event, "detail": detail }),
    )?;
    Ok(())
}
