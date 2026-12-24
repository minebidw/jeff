//! One small error type shared by every Rust module and surfaced (as a
//! string) to TypeScript across the IPC bridge.

use std::fmt;

#[derive(Debug)]
pub enum Error {
    Io(std::io::Error),
    Tauri(tauri::Error),
    Wasm(wasmtime::Error),
    Base64(String),
    InvalidAppId(String),
    InvalidPath(String),
    InvalidDownload(String),
    DownloadConflict(String),
    NotFound(String),
    BadModule(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(e) => write!(f, "filesystem error: {e}"),
            Error::Tauri(e) => write!(f, "tauri error: {e}"),
            Error::Wasm(e) => write!(f, "wasm error: {e}"),
            Error::Base64(msg) => write!(f, "invalid base64 payload: {msg}"),
            Error::InvalidAppId(id) => write!(
                f,
                "invalid app id {id:?}: must be 1-64 ASCII alphanumerics, '-' or '_'"
            ),
            Error::InvalidPath(path) => {
                write!(
                    f,
                    "invalid path {path:?}: unsafe as an app-relative entry path"
                )
            }
            Error::InvalidDownload(msg) => write!(f, "invalid package download: {msg}"),
            Error::DownloadConflict(msg) => write!(f, "package download conflict: {msg}"),
            Error::NotFound(path) => write!(f, "not found: {path}"),
            Error::BadModule(msg) => write!(f, "rejected wasm module: {msg}"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Io(e) => Some(e),
            Error::Tauri(e) => Some(e),
            // wasmtime::Error is an anyhow::Error, which is not a std Error,
            // so it has no source(); its Display still carries the details.
            _ => None,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e)
    }
}

impl From<tauri::Error> for Error {
    fn from(e: tauri::Error) -> Self {
        Error::Tauri(e)
    }
}

impl From<wasmtime::Error> for Error {
    fn from(e: wasmtime::Error) -> Self {
        Error::Wasm(e)
    }
}

/// Journal/IPC payloads are deserialized defensively; malformed JSON is an
/// expected, recoverable outcome and maps onto the shared error type.
impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::InvalidDownload(format!("malformed package journal payload: {e}"))
    }
}

/// Tauri commands serialize errors as strings across the IPC bridge.
impl serde::Serialize for Error {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Error>;
