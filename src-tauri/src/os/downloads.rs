//! Pure download-domain contracts for crash-resumable package staging.
//!
//! This module validates untrusted IPC data and defines journal/progress
//! payloads. All filesystem access remains in [`crate::os::fs`].

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::os::paths::{validate_app_id, validate_entry_rel_path, validate_package_cid};

/// Hard cap on inventory entries; mirrors `MAX_PACKAGE_ENTRIES` in
/// `src/shared/downloads.ts`.
pub const MAX_PACKAGE_ENTRIES: usize = 10_000;
/// Hard cap on the exact decoded package size; mirrors TypeScript.
pub const MAX_PACKAGE_TOTAL_BYTES: u64 = 8 * 1024 * 1024 * 1024;
/// Maximum decoded bytes accepted in one IPC chunk.
pub const MAX_CHUNK_BYTES: usize = 4 * 1024 * 1024;
/// Maximum canonical CID characters accepted as a staging-directory token
/// (contract mirror of the TS canonical validator; `paths::validate_package_cid`
/// enforces the same bound).
#[allow(dead_code)]
pub const MAX_PACKAGE_CID_BYTES: usize = 100;

/// UnixFS node classification used in a package inventory.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PackageEntryKind {
    #[serde(rename = "file")]
    File,
    #[serde(rename = "directory")]
    Directory,
}

/// One descendant of a package root directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageEntry {
    pub path: String,
    pub kind: PackageEntryKind,
    pub cid: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
}

/// A validated recursive inventory of a package root.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageInventory {
    pub root_cid: String,
    pub entries: Vec<PackageEntry>,
    pub total_bytes: u64,
    pub file_count: usize,
    pub directory_count: usize,
}

impl PackageInventory {
    /// Canonical staging CID as a borrowed string.
    #[must_use]
    pub fn root_cid(&self) -> &str {
        &self.root_cid
    }
}

/// Recovery state of one inventory file on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum PackageFileStatus {
    #[serde(rename = "pending")]
    Pending,
    #[serde(rename = "partial")]
    Partial,
    #[serde(rename = "complete")]
    Complete,
}

/// Disk-backed progress for one file in a staged package.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageFileProgress {
    pub path: String,
    pub cid: String,
    pub expected_bytes: u64,
    pub persisted_bytes: u64,
    pub status: PackageFileStatus,
}

/// A complete view of a staged package after reconciling disk state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageDownloadSnapshot {
    pub app_id: String,
    pub package_cid: String,
    pub inventory: PackageInventory,
    pub total_bytes: u64,
    pub persisted_bytes: u64,
    pub file_count: usize,
    pub completed_file_count: usize,
    pub files: Vec<PackageFileProgress>,
}

/// Result of one accepted offset chunk write.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageChunkWriteResult {
    pub path: String,
    pub persisted_bytes: u64,
}

/// Validate that `app_id` is the same safe slug used for install paths.
///
/// # Errors
/// - [`Error::InvalidAppId`] when path validation rejects the id.
pub fn validate_staging_app_id(app_id: &str) -> Result<()> {
    validate_app_id(app_id)
}

/// Validate an untrusted package inventory for staging.
///
/// # Arguments
/// - `app_id`: Untrusted staging app id.
/// - `package_cid`: Untrusted canonical staging token.
/// - `inventory`: Inventory deserialized from IPC or disk.
///
/// # Returns
/// `Ok(())` when the inventory is valid for this download.
///
/// # Errors
/// - [`Error::InvalidAppId`] when the app id is unsafe.
/// - [`Error::InvalidPath`] when a package CID/path is unsafe.
/// - [`Error::InvalidDownload`] when an inventory aggregate, size, CID, or
///   path-uniqueness rule is violated.
///
/// # Postconditions
/// - `inventory.root_cid` equals `package_cid`.
/// - Every path is safe and unique case-insensitively.
/// - Aggregate byte/count fields match `entries` and stay within hard caps.
pub fn validate_package_inventory(
    app_id: &str,
    package_cid: &str,
    inventory: &PackageInventory,
) -> Result<()> {
    validate_staging_app_id(app_id)?;
    validate_package_cid(package_cid)?;
    if inventory.root_cid != package_cid {
        return Err(Error::InvalidDownload(
            "package inventory root does not match staging package CID".to_string(),
        ));
    }
    if inventory.entries.len() > MAX_PACKAGE_ENTRIES {
        return Err(Error::InvalidDownload(format!(
            "package inventory exceeds {MAX_PACKAGE_ENTRIES} entries"
        )));
    }
    if inventory.total_bytes > MAX_PACKAGE_TOTAL_BYTES {
        return Err(Error::InvalidDownload(format!(
            "package inventory exceeds {MAX_PACKAGE_TOTAL_BYTES} bytes"
        )));
    }

    let mut seen_exact = std::collections::HashSet::new();
    let mut seen_case_insensitive = std::collections::HashSet::new();
    let mut total_bytes = 0u64;
    let mut file_count = 0usize;
    let mut directory_count = 0usize;

    for entry in &inventory.entries {
        validate_entry_rel_path(&entry.path)?;
        validate_package_cid(&entry.cid)?;
        match entry.kind {
            PackageEntryKind::File => {
                let size = entry.size_bytes.ok_or_else(|| {
                    Error::InvalidDownload(format!("file {} has no size", entry.path))
                })?;
                total_bytes = total_bytes
                    .checked_add(size)
                    .ok_or_else(|| Error::InvalidDownload("package size overflow".to_string()))?;
                if total_bytes > MAX_PACKAGE_TOTAL_BYTES {
                    return Err(Error::InvalidDownload(format!(
                        "package inventory exceeds {MAX_PACKAGE_TOTAL_BYTES} bytes"
                    )));
                }
                file_count += 1;
            }
            PackageEntryKind::Directory => {
                if entry.size_bytes.is_some() {
                    return Err(Error::InvalidDownload(format!(
                        "directory {} must not have a size",
                        entry.path
                    )));
                }
                directory_count += 1;
            }
        }

        if !seen_exact.insert(entry.path.clone())
            || !seen_case_insensitive.insert(entry.path.to_ascii_lowercase())
        {
            return Err(Error::InvalidDownload(format!(
                "package contains conflicting path {}",
                entry.path
            )));
        }
    }

    if total_bytes != inventory.total_bytes
        || file_count != inventory.file_count
        || directory_count != inventory.directory_count
        || file_count + directory_count != inventory.entries.len()
    {
        return Err(Error::InvalidDownload(
            "package inventory aggregates do not match entries".to_string(),
        ));
    }
    Ok(())
}

/// Find one file entry in an inventory.
///
/// # Arguments
/// - `inventory`: A validated package inventory.
/// - `path`: Exact canonical path of the entry.
///
/// # Returns
/// The matching file entry, or `None` when absent.
#[must_use]
pub fn find_file_entry<'a>(
    inventory: &'a PackageInventory,
    path: &str,
) -> Option<&'a PackageEntry> {
    inventory
        .entries
        .iter()
        .find(|entry| entry.path == path && entry.kind == PackageEntryKind::File)
}

/// Validate the bound for one decoded chunk.
///
/// # Errors
/// - [`Error::InvalidDownload`] when the chunk is empty or exceeds
///   [`MAX_CHUNK_BYTES`].
pub fn validate_chunk_size(bytes: &[u8]) -> Result<()> {
    if bytes.is_empty() {
        return Err(Error::InvalidDownload("empty chunk".to_string()));
    }
    if bytes.len() > MAX_CHUNK_BYTES {
        return Err(Error::InvalidDownload(format!(
            "chunk exceeds {} bytes",
            MAX_CHUNK_BYTES
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inventory() -> PackageInventory {
        serde_json::from_value(serde_json::json!({
            "rootCid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            "entries": [
                { "path": "wasm", "kind": "directory", "cid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi" },
                { "path": "wasm/app.wasm", "kind": "file", "cid": "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti", "sizeBytes": 5 }
            ],
            "totalBytes": 5,
            "fileCount": 1,
            "directoryCount": 1
        }))
        .unwrap()
    }

    #[test]
    fn accepts_valid_inventory() {
        let inventory = inventory();
        assert!(validate_package_inventory(
            "demo",
            "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            &inventory
        )
        .is_ok());
    }

    #[test]
    fn rejects_bad_app_root_and_aggregates() {
        let inventory = inventory();
        assert!(
            validate_package_inventory("../demo", inventory.root_cid(), &inventory).is_err(),
            "unsafe app id must be rejected"
        );
        assert!(
            validate_package_inventory("demo", "other", &inventory).is_err(),
            "mismatched root CID must be rejected"
        );
        let mut bad = inventory.clone();
        bad.total_bytes = 4;
        assert!(
            validate_package_inventory("demo", inventory.root_cid(), &bad).is_err(),
            "wrong aggregate must be rejected"
        );
    }

    #[test]
    fn rejects_chunk_size_violations() {
        assert!(validate_chunk_size(&[]).is_err());
        assert!(validate_chunk_size(&vec![0u8; MAX_CHUNK_BYTES + 1]).is_err());
        assert!(validate_chunk_size(&[1]).is_ok());
    }
}
