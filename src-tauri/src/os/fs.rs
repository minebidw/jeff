//! All operating-system filesystem access lives here — no other Rust module
//! touches the disk directly.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::Manager;

use super::downloads;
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

/// Create one app's install folder with all mandatory subfolders.
///
/// Layout: `<apps_dir>/<app_id>/{wasm,shaders,assets,usr}` (see
/// `docs/architecture.md` § "App installation structure"). Idempotent:
/// existing folders are left untouched.
///
/// # Errors
/// - [`Error::InvalidAppId`] if `app_id` fails path validation.
/// - [`Error::Io`] if any directory cannot be created.
///
/// # Postconditions
/// - On success the app folder and every subfolder in
///   [`paths::APP_SUBDIRS`](crate::os::paths::APP_SUBDIRS) exist; the
///   returned path is the app folder.
pub fn create_app_structure(apps_dir: &Path, app_id: &str) -> Result<PathBuf> {
    let app_dir = paths::app_dir_path(apps_dir, app_id)?;
    fs::create_dir_all(&app_dir)?;
    for sub in paths::APP_SUBDIRS {
        fs::create_dir_all(app_dir.join(sub))?;
    }
    Ok(app_dir)
}

/// Delete one app's install folder recursively, ignoring a missing folder.
///
/// # Errors
/// - [`Error::InvalidAppId`] if `app_id` fails path validation.
/// - [`Error::Io`] if an existing folder cannot be removed.
///
/// # Postconditions
/// - No directory remains at the app folder path (a missing folder is success).
pub fn remove_app_dir(apps_dir: &Path, app_id: &str) -> Result<()> {
    let app_dir = paths::app_dir_path(apps_dir, app_id)?;
    if app_dir.is_dir() {
        fs::remove_dir_all(&app_dir)?;
    }
    Ok(())
}

// ── Crash-resumable package staging ─────────────────────────────────────────

use std::io::{Seek, SeekFrom, Write};

/// `<app data dir>/downloads` — staging root for crash-resumable packages.
///
/// # Returns
/// Existing `downloads` directory under the app's data dir.
///
/// # Errors
/// - [`Error::Tauri`] if the app data dir cannot be resolved.
/// - [`Error::Io`] if the directory cannot be created.
///
/// # Postconditions
/// - The returned directory exists when `Ok` is returned.
pub fn downloads_dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_data_dir()?.join("downloads");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Atomically create or replace a file via temp-file + rename.
///
/// # Errors
/// - [`Error::Io`] if writing, syncing, or atomic replacement fails.
///
/// # Postconditions
/// - On success `path` contains exactly `data`; no partially written file
///   is published at the destination.
pub(crate) fn atomic_write(path: &Path, data: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let mut temp = path.as_os_str().to_os_string();
    temp.push(format!(".tmp-{}-{nanos}", std::process::id()));
    let temp = PathBuf::from(temp);
    let mut file = fs::File::create(&temp)?;
    file.write_all(data)?;
    file.sync_all()?;
    fs::rename(&temp, path)?;
    Ok(())
}

/// Resolve, create, and verify the parent directory of a staged file.
///
/// This defends against a pre-existing symlink directory redirecting writes
/// outside the download's package-files root.
///
/// # Errors
/// - [`Error::InvalidDownload`] when canonicalized parents disagree.
/// - [`Error::Io`] when creation/canonicalization fails.
fn ensure_parent_inside(files_root: &Path, target_parent: &Path) -> Result<()> {
    fs::create_dir_all(target_parent)?;
    let canonical_root = files_root.canonicalize()?;
    let canonical_parent = target_parent.canonicalize()?;
    if !canonical_parent.starts_with(&canonical_root) {
        return Err(Error::InvalidDownload(format!(
            "staging path escapes {}",
            files_root.display()
        )));
    }
    Ok(())
}

fn journal_path(download_dir: &Path) -> PathBuf {
    download_dir.join("journal.json")
}

/// Read and validate the journal for one staged package.
///
/// # Errors
/// - [`Error::InvalidPath`] when app/CID/path tokens are unsafe.
/// - [`Error::Io`] when the journal cannot be read or parsed.
/// - [`Error::InvalidDownload`] when its inventory violates the contract.
pub fn read_package_inventory(
    downloads_dir: &Path,
    app_id: &str,
    package_cid: &str,
) -> Result<downloads::PackageInventory> {
    let download_dir = paths::package_download_path(downloads_dir, app_id, package_cid)?;
    let bytes = fs::read(journal_path(&download_dir))?;
    let inventory = serde_json::from_slice(&bytes)?;
    downloads::validate_package_inventory(app_id, package_cid, &inventory)?;
    Ok(inventory)
}

/// Create staging folders and atomically persist a package inventory.
///
/// # Errors
/// - Validation errors per
///   [`downloads::validate_package_inventory`](crate::os::downloads::validate_package_inventory).
/// - [`Error::Io`] if directories or the journal cannot be written.
///
/// # Postconditions
/// - `journal.json` contains exactly the validated inventory.
/// - Every inventory directory and file parent exists.
/// - Calling again with the same inventory preserves staged data.
pub fn begin_package_download(
    downloads_dir: &Path,
    app_id: &str,
    inventory: &downloads::PackageInventory,
) -> Result<PathBuf> {
    downloads::validate_package_inventory(app_id, inventory.root_cid(), inventory)?;
    let download_dir = paths::package_download_path(downloads_dir, app_id, inventory.root_cid())?;
    let files_root = paths::package_files_path(&download_dir)?;
    fs::create_dir_all(&files_root)?;

    for entry in &inventory.entries {
        let path = paths::package_download_file_path(&download_dir, &entry.path)?;
        let target = if entry.kind == downloads::PackageEntryKind::File {
            path.parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| files_root.clone())
        } else {
            path.clone()
        };
        ensure_parent_inside(&files_root, &target)?;
        if entry.kind == downloads::PackageEntryKind::Directory && !path.is_dir() {
            fs::create_dir_all(&path)?;
        }
    }

    let journal = journal_path(&download_dir);
    if journal.is_file() {
        let existing = fs::read(&journal)?;
        if let Ok(existing) = serde_json::from_slice::<downloads::PackageInventory>(&existing) {
            if existing != *inventory {
                return Err(Error::DownloadConflict(format!(
                    "existing journal for {} conflicts with supplied inventory",
                    inventory.root_cid()
                )));
            }
        }
    }

    atomic_write(&journal, &serde_json::to_vec(inventory)?)?;
    Ok(download_dir)
}

/// Reconcile one inventory file with its final/partial disk state.
///
/// A `.part` at the expected size is promoted to its final name, recovering a
/// crash between the final write and rename. A final file of the wrong size is
/// removed so the next retry starts cleanly.
///
/// # Errors
/// - [`Error::InvalidDownload`] when a file inventory entry has no size.
/// - [`Error::DownloadConflict`] when staged paths are symlinks/non-files.
/// - [`Error::Io`] for metadata, truncation, or rename failures.
fn reconcile_package_file(
    download_dir: &Path,
    entry: &downloads::PackageEntry,
) -> Result<(u64, downloads::PackageFileStatus)> {
    let expected = entry
        .size_bytes
        .ok_or_else(|| Error::InvalidDownload(format!("file {} has no size", entry.path)))?;
    let final_path = paths::package_download_file_path(download_dir, &entry.path)?;
    let part_path = paths::package_download_part_path(download_dir, &entry.path)?;

    if let Ok(metadata) = final_path.symlink_metadata() {
        if metadata.file_type().is_symlink() {
            return Err(Error::DownloadConflict(format!(
                "staged file {} is a symlink",
                entry.path
            )));
        }
        if metadata.is_file() && metadata.len() == expected {
            if part_path.exists() {
                fs::remove_file(&part_path)?;
            }
            return Ok((expected, downloads::PackageFileStatus::Complete));
        }
        fs::remove_file(&final_path)?;
    }

    if !part_path.exists() {
        return Ok((0, downloads::PackageFileStatus::Pending));
    }
    let metadata = part_path.symlink_metadata()?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(Error::DownloadConflict(format!(
            "staged part {} is not a regular file",
            entry.path
        )));
    }

    let persisted = metadata.len();
    if persisted > expected {
        let file = fs::OpenOptions::new().write(true).open(&part_path)?;
        file.set_len(expected)?;
        file.sync_all()?;
        return Ok((expected, downloads::PackageFileStatus::Partial));
    }
    if persisted == expected {
        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(&part_path, &final_path)?;
        return Ok((expected, downloads::PackageFileStatus::Complete));
    }
    Ok((persisted, downloads::PackageFileStatus::Partial))
}

/// Build a snapshot by reconciling every file in the journal.
///
/// # Errors
/// - Errors from [`reconcile_package_file`] and inventory validation.
pub fn package_download_snapshot(
    app_id: &str,
    package_cid: &str,
    inventory: &downloads::PackageInventory,
    download_dir: &Path,
) -> Result<downloads::PackageDownloadSnapshot> {
    downloads::validate_package_inventory(app_id, package_cid, inventory)?;
    let mut files = Vec::new();
    let mut persisted_bytes = 0u64;
    let mut completed_file_count = 0usize;

    for entry in &inventory.entries {
        if entry.kind != downloads::PackageEntryKind::File {
            continue;
        }
        let (persisted, status) = reconcile_package_file(download_dir, entry)?;
        persisted_bytes = persisted_bytes
            .checked_add(persisted)
            .ok_or_else(|| Error::InvalidDownload("persisted size overflow".to_string()))?;
        if status == downloads::PackageFileStatus::Complete {
            completed_file_count += 1;
        }
        files.push(downloads::PackageFileProgress {
            path: entry.path.clone(),
            cid: entry.cid.clone(),
            expected_bytes: entry.size_bytes.unwrap_or_default(),
            persisted_bytes: persisted,
            status,
        });
    }

    Ok(downloads::PackageDownloadSnapshot {
        app_id: app_id.to_string(),
        package_cid: package_cid.to_string(),
        inventory: inventory.clone(),
        total_bytes: inventory.total_bytes,
        persisted_bytes,
        file_count: inventory.file_count,
        completed_file_count,
        files,
    })
}

/// Read one staged package and reconcile its on-disk fragments.
///
/// # Errors
/// - [`Error::NotFound`] when its journal is absent.
/// - Validation/IO errors from journal reading and reconciliation.
pub fn read_package_download_snapshot(
    downloads_dir: &Path,
    app_id: &str,
    package_cid: &str,
) -> Result<downloads::PackageDownloadSnapshot> {
    let download_dir = paths::package_download_path(downloads_dir, app_id, package_cid)?;
    if !journal_path(&download_dir).is_file() {
        return Err(Error::NotFound(download_dir.display().to_string()));
    }
    let inventory = read_package_inventory(downloads_dir, app_id, package_cid)?;
    package_download_snapshot(app_id, package_cid, &inventory, &download_dir)
}

/// List every readable staged download, sorted by app id then package CID.
///
/// Malformed staging folders are skipped so one corrupt download cannot make
/// the whole startup list unavailable.
///
/// # Errors
/// - [`Error::Io`] only when the staging root or an app-level directory cannot
///   be listed.
pub fn list_package_download_snapshots(
    downloads_dir: &Path,
) -> Result<Vec<downloads::PackageDownloadSnapshot>> {
    let mut out = Vec::new();
    for app_entry in fs::read_dir(downloads_dir)? {
        let app_entry = app_entry?;
        if !app_entry.path().is_dir() {
            continue;
        }
        let app_id = app_entry.file_name().to_string_lossy().into_owned();
        for package_entry in fs::read_dir(app_entry.path())? {
            let package_entry = package_entry?;
            if !package_entry.path().is_dir() {
                continue;
            }
            let package_cid = package_entry.file_name().to_string_lossy().into_owned();
            if let Ok(snapshot) =
                read_package_download_snapshot(downloads_dir, &app_id, &package_cid)
            {
                out.push(snapshot);
            }
        }
    }
    out.sort_by(|left, right| {
        (&left.app_id, &left.package_cid).cmp(&(&right.app_id, &right.package_cid))
    });
    Ok(out)
}

/// Append decoded bytes at an explicit offset to one staged file.
///
/// # Returns
/// The authoritative on-disk length after a durable write.
///
/// # Errors
/// - Validation/conflict errors when the path, inventory entry, offset, size,
///   canonical containment, or existing `.part` length disagree.
/// - [`Error::Io`] when opening, writing, syncing, or repair fails.
///
/// # Postconditions
/// - On success the `.part` file is synced and has exactly the returned length.
pub fn write_package_chunk(
    downloads_dir: &Path,
    app_id: &str,
    inventory: &downloads::PackageInventory,
    path: &str,
    offset: u64,
    bytes: &[u8],
) -> Result<u64> {
    downloads::validate_chunk_size(bytes)?;
    downloads::validate_package_inventory(app_id, inventory.root_cid(), inventory)?;
    let entry = downloads::find_file_entry(inventory, path)
        .ok_or_else(|| Error::InvalidDownload(format!("path is not an inventory file: {path}")))?;
    let expected = entry.size_bytes.unwrap_or_default();
    if offset > expected {
        return Err(Error::DownloadConflict(format!(
            "offset {offset} exceeds expected size {expected} for {path}"
        )));
    }
    let remaining = expected - offset;
    if bytes.len() as u64 > remaining {
        return Err(Error::DownloadConflict(format!(
            "chunk overruns expected size for {path}"
        )));
    }

    let download_dir = paths::package_download_path(downloads_dir, app_id, inventory.root_cid())?;
    let files_root = paths::package_files_path(&download_dir)?;
    let final_path = paths::package_download_file_path(&download_dir, path)?;
    let part_path = paths::package_download_part_path(&download_dir, path)?;

    if let Some(parent) = final_path.parent() {
        ensure_parent_inside(&files_root, parent)?;
    }
    for candidate in [&final_path, &part_path] {
        if let Ok(metadata) = candidate.symlink_metadata() {
            if metadata.file_type().is_symlink() {
                return Err(Error::DownloadConflict(format!(
                    "staging path {} is a symlink",
                    candidate.display()
                )));
            }
        }
    }

    if final_path.is_file() && final_path.metadata()?.len() == expected {
        return Ok(expected);
    }
    if final_path.exists() {
        fs::remove_file(&final_path)?;
    }

    let actual = if part_path.exists() {
        part_path.metadata()?.len()
    } else if offset == 0 {
        0
    } else {
        return Err(Error::DownloadConflict(format!(
            "missing part for {path}; expected offset {offset}"
        )));
    };
    if actual != offset {
        return Err(Error::DownloadConflict(format!(
            "part for {path} has {actual} bytes; expected offset {offset}"
        )));
    }

    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(&part_path)?;
    file.set_len(offset)?;
    file.seek(SeekFrom::Start(offset))?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(file.metadata()?.len())
}

/// Promote a fully written `.part` file to its final staged name.
///
/// # Returns
/// The final persisted file length.
///
/// # Errors
/// - Conflict/validation errors for unknown paths, symlinks, wrong part size,
///   or an existing final file at the wrong size.
/// - [`Error::Io`] for file creation/rename failures.
///
/// # Postconditions
/// - On success the final file exists with the inventory size and no `.part`
///   remains for that path.
pub fn complete_package_file(
    downloads_dir: &Path,
    app_id: &str,
    inventory: &downloads::PackageInventory,
    path: &str,
) -> Result<u64> {
    downloads::validate_package_inventory(app_id, inventory.root_cid(), inventory)?;
    let entry = downloads::find_file_entry(inventory, path)
        .ok_or_else(|| Error::InvalidDownload(format!("path is not an inventory file: {path}")))?;
    let expected = entry.size_bytes.unwrap_or_default();
    let download_dir = paths::package_download_path(downloads_dir, app_id, inventory.root_cid())?;
    let files_root = paths::package_files_path(&download_dir)?;
    let final_path = paths::package_download_file_path(&download_dir, path)?;
    let part_path = paths::package_download_part_path(&download_dir, path)?;

    if let Some(parent) = final_path.parent() {
        ensure_parent_inside(&files_root, parent)?;
    }
    if final_path.is_file() && final_path.metadata()?.len() == expected {
        if part_path.exists() {
            fs::remove_file(&part_path)?;
        }
        return Ok(expected);
    }

    if part_path.symlink_metadata().is_ok() {
        let metadata = part_path.symlink_metadata()?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(Error::DownloadConflict(format!(
                "staged part for {path} is not a regular file"
            )));
        }
        if metadata.len() != expected {
            return Err(Error::DownloadConflict(format!(
                "staged part for {path} has {} bytes; expected {expected}",
                metadata.len()
            )));
        }
    } else if expected == 0 {
        let file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&part_path)?;
        file.sync_all()?;
    } else {
        return Err(Error::NotFound(part_path.display().to_string()));
    }

    fs::rename(&part_path, &final_path)?;
    Ok(expected)
}

/// Delete one staged package, including its journal and fragments.
///
/// # Errors
/// - [`Error::InvalidAppId`]/[`Error::InvalidPath`] for unsafe identifiers.
/// - [`Error::Io`] if an existing staging folder cannot be removed.
///
/// # Postconditions
/// - No directory remains at the staging path (missing is success).
pub fn discard_package_download(
    downloads_dir: &Path,
    app_id: &str,
    package_cid: &str,
) -> Result<()> {
    let download_dir = paths::package_download_path(downloads_dir, app_id, package_cid)?;
    if download_dir.is_dir() {
        fs::remove_dir_all(&download_dir)?;
    }
    Ok(())
}

#[cfg(test)]
mod staging_tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jeff_fs_test_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn demo_inventory() -> downloads::PackageInventory {
        serde_json::from_value(serde_json::json!({
            "rootCid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
            "entries": [
                { "path": "wasm", "kind": "directory", "cid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi" },
                { "path": "wasm/app.wasm", "kind": "file", "cid": "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti", "sizeBytes": 5 },
                { "path": "assets/empty.txt", "kind": "file", "cid": "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti", "sizeBytes": 0 }
            ],
            "totalBytes": 5,
            "fileCount": 2,
            "directoryCount": 1
        }))
        .unwrap()
    }

    fn dir_path(downloads: &Path, app_id: &str, package_cid: &str) -> PathBuf {
        paths::package_download_path(downloads, app_id, package_cid).unwrap()
    }

    #[test]
    fn begins_and_reads_staged_package() {
        let downloads = temp_dir("downloads_begin");
        let inventory = demo_inventory();
        let dir = begin_package_download(&downloads, "demo", &inventory).unwrap();
        assert!(dir.join("journal.json").is_file());
        assert!(dir.join("files/wasm").is_dir());
        assert!(dir.join("files/assets").is_dir());

        // Begin is idempotent and preserves the staging directory.
        assert_eq!(
            begin_package_download(&downloads, "demo", &inventory).unwrap(),
            dir
        );

        let snapshot =
            read_package_download_snapshot(&downloads, "demo", inventory.root_cid()).unwrap();
        assert_eq!(snapshot.app_id, "demo");
        assert_eq!(snapshot.total_bytes, 5);
        assert_eq!(snapshot.persisted_bytes, 0);
        assert_eq!(snapshot.completed_file_count, 0);
        assert_eq!(snapshot.files.len(), 2);
        assert!(snapshot
            .files
            .iter()
            .all(|file| file.status == downloads::PackageFileStatus::Pending));

        discard_package_download(&downloads, "demo", inventory.root_cid()).unwrap();
        assert!(!dir.exists());
        fs::remove_dir_all(&downloads).unwrap();
    }

    #[test]
    fn writes_chunks_and_completes_files() {
        let downloads = temp_dir("downloads_chunks");
        let inventory = demo_inventory();
        let root = inventory.root_cid().to_string();
        begin_package_download(&downloads, "demo", &inventory).unwrap();

        let first = write_package_chunk(
            &downloads,
            "demo",
            &inventory,
            "wasm/app.wasm",
            0,
            &[1, 2, 3],
        )
        .unwrap();
        assert_eq!(first, 3);

        let second =
            write_package_chunk(&downloads, "demo", &inventory, "wasm/app.wasm", 3, &[4, 5])
                .unwrap();
        assert_eq!(second, 5);

        complete_package_file(&downloads, "demo", &inventory, "wasm/app.wasm").unwrap();
        let empty =
            complete_package_file(&downloads, "demo", &inventory, "assets/empty.txt").unwrap();
        assert_eq!(empty, 0);

        let snapshot = read_package_download_snapshot(&downloads, "demo", &root).unwrap();
        assert_eq!(snapshot.total_bytes, 5);
        assert_eq!(snapshot.persisted_bytes, 5);
        assert_eq!(snapshot.completed_file_count, 2);
        assert!(snapshot
            .files
            .iter()
            .all(|file| file.status == downloads::PackageFileStatus::Complete));
        assert_eq!(
            fs::read(dir_path(&downloads, "demo", &root).join("files/wasm/app.wasm")).unwrap(),
            vec![1, 2, 3, 4, 5]
        );
        fs::remove_dir_all(&downloads).unwrap();
    }

    #[test]
    fn rejects_unsafe_and_conflicting_chunk_writes() {
        let downloads = temp_dir("downloads_conflict");
        let inventory = demo_inventory();
        begin_package_download(&downloads, "demo", &inventory).unwrap();

        assert!(write_package_chunk(&downloads, "demo", &inventory, "../escape", 0, &[1]).is_err());
        assert!(
            write_package_chunk(&downloads, "demo", &inventory, "unknown.txt", 0, &[1]).is_err()
        );
        assert!(
            write_package_chunk(&downloads, "demo", &inventory, "wasm/app.wasm", 1, &[1]).is_err()
        );
        assert!(
            write_package_chunk(&downloads, "demo", &inventory, "wasm/app.wasm", 4, &[1, 2])
                .is_err()
        );

        write_package_chunk(&downloads, "demo", &inventory, "wasm/app.wasm", 0, &[1]).unwrap();
        assert!(
            write_package_chunk(&downloads, "demo", &inventory, "wasm/app.wasm", 0, &[9]).is_err()
        );

        // A truncated part is resumable; bytes beyond the expected size are
        // discarded by reconciliation.
        let part =
            dir_path(&downloads, "demo", inventory.root_cid()).join("files/wasm/app.wasm.part");
        fs::write(&part, [1, 2, 3, 4, 5, 6, 7]).unwrap();
        let snapshot =
            read_package_download_snapshot(&downloads, "demo", inventory.root_cid()).unwrap();
        let file = snapshot
            .files
            .iter()
            .find(|f| f.path == "wasm/app.wasm")
            .unwrap();
        assert_eq!(file.persisted_bytes, 5);
        assert_eq!(fs::metadata(&part).unwrap().len(), 5);
        fs::remove_dir_all(&downloads).unwrap();
    }

    #[test]
    fn rejects_conflicting_journal_on_resume() {
        let downloads = temp_dir("downloads_conflict_journal");
        let inventory = demo_inventory();
        begin_package_download(&downloads, "demo", &inventory).unwrap();

        let mut changed = inventory.clone();
        changed.entries[1].size_bytes = Some(4);
        changed.total_bytes = 4;
        assert!(
            begin_package_download(&downloads, "demo", &changed).is_err(),
            "a valid conflicting journal must not be rebound"
        );
        let unchanged =
            read_package_download_snapshot(&downloads, "demo", inventory.root_cid()).unwrap();
        assert_eq!(unchanged.total_bytes, 5);
        fs::remove_dir_all(&downloads).unwrap();
    }

    #[test]
    fn repairs_completed_file_of_the_wrong_size() {
        let downloads = temp_dir("downloads_repair");
        let inventory = demo_inventory();
        let root = inventory.root_cid().to_string();
        let dir = begin_package_download(&downloads, "demo", &inventory).unwrap();
        let final_path = dir.join("files/wasm/app.wasm");
        fs::write(&final_path, [9, 9]).unwrap();

        let snapshot = read_package_download_snapshot(&downloads, "demo", &root).unwrap();
        let file = snapshot
            .files
            .iter()
            .find(|f| f.path == "wasm/app.wasm")
            .unwrap();
        assert_eq!(file.persisted_bytes, 0);
        assert_eq!(file.status, downloads::PackageFileStatus::Pending);
        assert!(!final_path.exists());
        fs::remove_dir_all(&downloads).unwrap();
    }
}
