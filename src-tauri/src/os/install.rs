//! Folder-based package installation: promote a staged download into the
//! mandatory app-folder layout (`<apps>/<id>/{wasm,shaders,assets,usr}`).
//!
//! This is the filesystem half of the target flow's install step
//! (`docs/architecture.md` В§ "Target flow: discovery в†’ license в†’ install в†’
//! run (folder-based)"); `bridge::commands::install_package` is its thin IPC
//! shell. Policy enforced here:
//!
//! - the staged journal must be valid and every file fully downloaded;
//! - every package entry must live inside one of the mandatory subfolders
//!   ([`crate::os::paths::APP_SUBDIRS`]);
//! - every `wasm/*.wasm` entry must compile against the sandboxed engine
//!   *before* the previous install is replaced;
//! - the lexicographically smallest `wasm/*.wasm` path becomes the default
//!   entry point, recorded in `app.json`;
//! - on success the staging download is discarded; on failure it is kept so
//!   a retry resumes instead of re-downloading.

use std::path::Path;

use serde::{Deserialize, Serialize};

use super::{downloads, fs, paths};
use crate::error::{Error, Result};

/// Metadata persisted inside an installed app folder (`app.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackageMetadata {
    /// Canonical package-root CID the app was installed from.
    pub package_cid: String,
    /// App-folder-relative default entry module (`wasm/...`).
    pub entry_point: String,
    /// Total installed byte size (sum over package files).
    pub total_bytes: u64,
}

/// One installed app as reported by listing: legacy single-module installs
/// carry `entry_point: None`, folder installs carry their recorded entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledAppEntry {
    pub id: String,
    pub size_bytes: u64,
    pub entry_point: Option<String>,
}

/// Reject package entries that live outside the mandatory subfolders.
///
/// The install layout only has `wasm/`, `shaders/`, `assets/` and `usr/`;
/// anything else in the package tree cannot be represented there, so the
/// install contract refuses it instead of silently dropping content.
///
/// # Errors
/// - [`Error::InvalidDownload`] when any entry's first path segment is not
///   one of [`paths::APP_SUBDIRS`].
fn validate_package_layout(inventory: &downloads::PackageInventory) -> Result<()> {
    for entry in &inventory.entries {
        let first = entry.path.split('/').next().unwrap_or_default();
        if !paths::APP_SUBDIRS.contains(&first) {
            return Err(Error::InvalidDownload(format!(
                "package entry {} is outside the mandatory app subfolders",
                entry.path
            )));
        }
    }
    Ok(())
}

/// The `wasm/*.wasm` entries of an inventory, sorted lexicographically.
fn wasm_module_paths(inventory: &downloads::PackageInventory) -> Vec<String> {
    let mut paths: Vec<String> = inventory
        .entries
        .iter()
        .filter(|entry| entry.kind == downloads::PackageEntryKind::File)
        .map(|entry| entry.path.clone())
        .filter(|path| path.starts_with("wasm/") && path.ends_with(".wasm"))
        .collect();
    paths.sort();
    paths
}

/// Verify every staged file is complete and every wasm module compiles.
///
/// Runs *before* the previous install is replaced so a broken package can
/// never destroy an existing working install.
///
/// # Errors
/// - [`Error::InvalidDownload`] when any file is not fully staged.
/// - Propagates reconciliation/IO errors from [`fs::package_download_snapshot`].
fn preflight(
    engine: &wasmtime::Engine,
    app_id: &str,
    inventory: &downloads::PackageInventory,
    download_dir: &Path,
) -> Result<()> {
    let snapshot =
        fs::package_download_snapshot(app_id, inventory.root_cid(), inventory, download_dir)?;
    if snapshot.completed_file_count != snapshot.file_count {
        return Err(Error::InvalidDownload(format!(
            "package download is incomplete: {}/{} files staged",
            snapshot.completed_file_count, snapshot.file_count
        )));
    }

    for path in wasm_module_paths(inventory) {
        let bytes = std::fs::read(paths::package_download_file_path(download_dir, &path)?)?;
        crate::wasm::runner::validate_module(engine, &bytes).map_err(|error| {
            Error::BadModule(format!("wasm module {path} failed to compile: {error}"))
        })?;
    }
    Ok(())
}

/// Copy one staged file into the installed app folder with containment
/// defense against pre-existing symlinked directories.
///
/// # Errors
/// - [`Error::DownloadConflict`] when the staged source is a symlink.
/// - [`Error::InvalidDownload`] when the destination parent canonicalizes
///   outside the app folder.
/// - [`Error::Io`] for read/write/canonicalization failures.
fn copy_staged_file(apps_dir: &Path, app_id: &str, download_dir: &Path, rel: &str) -> Result<()> {
    let source = paths::package_download_file_path(download_dir, rel)?;
    let metadata = source.symlink_metadata()?;
    if metadata.file_type().is_symlink() {
        return Err(Error::DownloadConflict(format!(
            "staged file {rel} is a symlink"
        )));
    }
    let bytes = std::fs::read(&source)?;

    let destination = paths::app_member_path(apps_dir, app_id, rel)?;
    let app_dir = paths::app_dir_path(apps_dir, app_id)?;
    if let Some(parent) = destination.parent() {
        std::fs::create_dir_all(parent)?;
        let canonical_app_dir = app_dir.canonicalize()?;
        let canonical_parent = parent.canonicalize()?;
        if !canonical_parent.starts_with(&canonical_app_dir) {
            return Err(Error::InvalidDownload(format!(
                "install path for {rel} escapes {}",
                app_dir.display()
            )));
        }
    }
    std::fs::write(&destination, bytes)?;
    Ok(())
}

/// Install a fully staged package download into the app-folder layout.
///
/// # Arguments
/// - `engine`: Hardened sandboxed engine used to compile-check wasm modules.
/// - `downloads_dir`: Staging root (`<app data>/downloads`).
/// - `apps_dir`: Install root (`<app data>/apps`).
/// - `app_id`: Untrusted install/staging app id.
/// - `package_cid`: Untrusted canonical package-root CID token.
///
/// # Returns
/// The metadata written to `<apps>/<id>/app.json` (package CID, entry point,
/// total bytes).
///
/// # Errors
/// - [`Error::InvalidAppId`]/[`Error::InvalidPath`] for unsafe identifiers.
/// - [`Error::NotFound`] when the staged journal is absent.
/// - [`Error::InvalidDownload`] when the journal is invalid, an entry lives
///   outside the mandatory subfolders, or any file is not fully staged.
/// - [`Error::BadModule`] when the package has no `wasm/*.wasm` entry or a
///   module fails to compile.
/// - [`Error::DownloadConflict`] when a staged file is a symlink.
/// - [`Error::Io`] for filesystem failures.
///
/// # Postconditions
/// - On success `<apps>/<id>/{wasm,shaders,assets,usr}` exists with the
///   package contents, `app.json` records the metadata, the legacy
///   `<id>.wasm` single-module file (if any) was removed, and the staging
///   folder no longer exists.
/// - On failure the previous install folder is untouched and the staging
///   download is preserved.
pub fn install_package_from_download(
    engine: &wasmtime::Engine,
    downloads_dir: &Path,
    apps_dir: &Path,
    app_id: &str,
    package_cid: &str,
) -> Result<InstalledPackageMetadata> {
    paths::validate_app_id(app_id)?;
    paths::validate_package_cid(package_cid)?;

    let inventory = fs::read_package_inventory(downloads_dir, app_id, package_cid)?;
    validate_package_layout(&inventory)?;
    let download_dir = paths::package_download_path(downloads_dir, app_id, package_cid)?;

    let modules = wasm_module_paths(&inventory);
    if modules.is_empty() {
        return Err(Error::BadModule(
            "package contains no wasm/*.wasm entry module".to_string(),
        ));
    }
    // Preflight compiles every module *before* touching the previous install.
    preflight(engine, app_id, &inventory, &download_dir)?;
    let entry_point = modules
        .first()
        .ok_or_else(|| {
            Error::BadModule("package contains no wasm/*.wasm entry module".to_string())
        })?
        .clone();

    // Replace: folder installs are idempotent reinstalls of the same app id.
    fs::remove_app_dir(apps_dir, app_id)?;
    fs::create_app_structure(apps_dir, app_id)?;
    // The legacy single-module file must not shadow the folder install.
    if paths::app_wasm_path(apps_dir, app_id)?.is_file() {
        fs::remove_app(apps_dir, app_id)?;
    }

    for entry in &inventory.entries {
        match entry.kind {
            downloads::PackageEntryKind::Directory => {
                let dir = paths::app_member_path(apps_dir, app_id, &entry.path)?;
                std::fs::create_dir_all(&dir)?;
            }
            downloads::PackageEntryKind::File => {
                copy_staged_file(apps_dir, app_id, &download_dir, &entry.path)?;
            }
        }
    }

    let metadata = InstalledPackageMetadata {
        package_cid: package_cid.to_string(),
        entry_point,
        total_bytes: inventory.total_bytes,
    };
    fs::atomic_write(
        &paths::app_metadata_path(apps_dir, app_id)?,
        &serde_json::to_vec(&metadata)?,
    )?;
    fs::discard_package_download(downloads_dir, app_id, package_cid)?;
    Ok(metadata)
}

/// Read one installed app's metadata record.
///
/// # Returns
/// `Ok(Some(metadata))` when `<apps>/<id>/app.json` exists and parses;
/// `Ok(None)` for legacy single-module installs (no record) and missing apps.
///
/// # Errors
/// - [`Error::InvalidAppId`] when the id is unsafe.
/// - [`Error::Io`] when an existing record cannot be read.
/// - [`Error::InvalidDownload`] when the record is not valid JSON or violates
///   the metadata contract.
pub fn read_app_metadata(
    apps_dir: &Path,
    app_id: &str,
) -> Result<Option<InstalledPackageMetadata>> {
    paths::validate_app_id(app_id)?;
    let path = paths::app_metadata_path(apps_dir, app_id)?;
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = std::fs::read(&path)?;
    let metadata: InstalledPackageMetadata = serde_json::from_slice(&bytes)?;
    // Validate the recorded entry point defensively: it must be a safe
    // app-folder-relative wasm path before anything runs it.
    read_entry_module_validation(&metadata.entry_point)?;
    Ok(Some(metadata))
}

/// Validate that `entry` is a runnable wasm entry path (`wasm/*.wasm`).
///
/// # Errors
/// - [`Error::InvalidPath`] when the entry fails entry-path validation, does
///   not start with `wasm/`, or does not end with `.wasm`.
pub(crate) fn read_entry_module_validation(entry: &str) -> Result<()> {
    paths::validate_entry_rel_path(entry)?;
    if !entry.starts_with("wasm/") || !entry.ends_with(".wasm") {
        return Err(Error::InvalidPath(entry.to_string()));
    }
    Ok(())
}

/// Read one installed app's wasm module bytes by entry path.
///
/// # Errors
/// - [`Error::InvalidAppId`]/[`Error::InvalidPath`] for unsafe identifiers or
///   a non-`wasm/*.wasm` entry.
/// - [`Error::NotFound`] when the module file does not exist.
/// - [`Error::Io`] when the read fails.
///
/// # Postconditions
/// - The resolved path lies inside the app folder.
pub fn read_entry_module(apps_dir: &Path, app_id: &str, entry: &str) -> Result<Vec<u8>> {
    paths::validate_app_id(app_id)?;
    read_entry_module_validation(entry)?;
    let path = paths::app_member_path(apps_dir, app_id, entry)?;
    if !path.is_file() {
        return Err(Error::NotFound(path.display().to_string()));
    }
    Ok(std::fs::read(&path)?)
}

/// List every installed app (legacy single-module and folder installs),
/// sorted by id. Folder installs take precedence when both forms exist.
///
/// # Errors
/// - [`Error::Io`] when the apps directory cannot be listed.
/// - [`Error::Io`]/[`Error::InvalidDownload`] when an existing `app.json`
///   record cannot be read or parsed (a broken folder install surfaces
///   instead of being silently hidden).
///
/// # Postconditions
/// - At most one entry per id; entries are sorted by id.
pub fn list_installed_packages(apps_dir: &Path) -> Result<Vec<InstalledAppEntry>> {
    let mut out: Vec<InstalledAppEntry> = fs::list_installed(apps_dir)?
        .into_iter()
        .map(|(id, size_bytes)| InstalledAppEntry {
            id,
            size_bytes,
            entry_point: None,
        })
        .collect();

    for entry in std::fs::read_dir(apps_dir)? {
        let entry = entry?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let id = match path.file_name().and_then(|name| name.to_str()) {
            Some(name) => name.to_string(),
            None => continue,
        };
        let metadata = read_app_metadata(apps_dir, &id)?;
        let Some(metadata) = metadata else {
            continue; // unrelated directory (no install record)
        };
        if let Some(existing) = out.iter_mut().find(|app| app.id == id) {
            existing.size_bytes = metadata.total_bytes;
            existing.entry_point = Some(metadata.entry_point);
        } else {
            out.push(InstalledAppEntry {
                id,
                size_bytes: metadata.total_bytes,
                entry_point: Some(metadata.entry_point),
            });
        }
    }

    out.sort_by(|left, right| left.id.cmp(&right.id));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// `(module (func (export "_start")))` вЂ” a valid trivial module.
    const HELLO: &[u8] = br#"(module (func (export "_start")))"#;

    /// Canonical directory/file CID stand-ins for staged journals.
    const DIR_CID: &str = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
    const FILE_CID: &str = "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti";

    /// Fresh temp dir pair (`downloads`, `apps`); caller removes the parent.
    fn temp_roots(name: &str) -> (PathBuf, PathBuf) {
        let root =
            std::env::temp_dir().join(format!("jeff_install_test_{}_{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let downloads = root.join("downloads");
        let apps = root.join("apps");
        std::fs::create_dir_all(&downloads).unwrap();
        std::fs::create_dir_all(&apps).unwrap();
        (downloads, apps)
    }

    /// Stage a package whose file contents are exactly the given bytes and
    /// mark every file complete (chunked through the real write path).
    fn stage_contentful(
        downloads_dir: &Path,
        app_id: &str,
        root_cid: &str,
        files: &[(&str, &[u8])],
        dirs: &[&str],
    ) -> downloads::PackageInventory {
        let mut entries = Vec::new();
        let mut total_bytes = 0u64;
        for dir in dirs {
            entries.push(serde_json::json!({ "path": dir, "kind": "directory", "cid": DIR_CID }));
        }
        for (path, bytes) in files {
            entries.push(serde_json::json!({
                "path": path, "kind": "file", "cid": FILE_CID, "sizeBytes": bytes.len()
            }));
            total_bytes += bytes.len() as u64;
        }
        let inventory: downloads::PackageInventory = serde_json::from_value(serde_json::json!({
            "rootCid": root_cid,
            "entries": entries,
            "totalBytes": total_bytes,
            "fileCount": files.len(),
            "directoryCount": dirs.len(),
        }))
        .unwrap();
        fs::begin_package_download(downloads_dir, app_id, &inventory).unwrap();
        for (path, bytes) in files {
            if bytes.is_empty() {
                fs::complete_package_file(downloads_dir, app_id, &inventory, path).unwrap();
                continue;
            }
            let mut offset = 0u64;
            for chunk in bytes.chunks(3) {
                fs::write_package_chunk(downloads_dir, app_id, &inventory, path, offset, chunk)
                    .unwrap();
                offset += chunk.len() as u64;
            }
            fs::complete_package_file(downloads_dir, app_id, &inventory, path).unwrap();
        }
        inventory
    }

    const ROOT: &str = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

    #[test]
    fn installs_fully_staged_package_into_app_layout() {
        let engine = crate::wasm::engine::global_engine();
        let (downloads, apps) = temp_roots("happy");
        let wasm = HELLO.to_vec();
        let shader = b"void main() {}".to_vec();
        let asset = b"data".to_vec();
        stage_contentful(
            &downloads,
            "demo",
            ROOT,
            &[
                ("wasm/app.wasm", wasm.as_slice()),
                ("wasm/extra/lib.wasm", wasm.as_slice()),
                ("shaders/basic.frag", shader.as_slice()),
                ("assets/data.bin", asset.as_slice()),
                ("usr/empty.txt", &[]),
            ],
            &["wasm", "wasm/extra", "shaders", "assets", "usr"],
        );

        let metadata =
            install_package_from_download(engine, &downloads, &apps, "demo", ROOT).unwrap();
        assert_eq!(metadata.entry_point, "wasm/app.wasm"); // lexicographically first
        assert_eq!(
            metadata.total_bytes,
            (wasm.len() + wasm.len() + shader.len() + asset.len()) as u64
        );

        let app_dir = paths::app_dir_path(&apps, "demo").unwrap();
        for sub in paths::APP_SUBDIRS {
            assert!(app_dir.join(sub).is_dir(), "{sub} must exist");
        }
        assert_eq!(std::fs::read(app_dir.join("wasm/app.wasm")).unwrap(), wasm);
        assert_eq!(
            std::fs::read(app_dir.join("wasm/extra/lib.wasm")).unwrap(),
            wasm
        );
        assert_eq!(
            std::fs::read(app_dir.join("shaders/basic.frag")).unwrap(),
            shader
        );
        assert_eq!(
            std::fs::read(app_dir.join("assets/data.bin")).unwrap(),
            asset
        );
        assert_eq!(
            std::fs::read(app_dir.join("usr/empty.txt")).unwrap(),
            Vec::<u8>::new()
        );

        let stored = read_app_metadata(&apps, "demo").unwrap().unwrap();
        assert_eq!(stored, metadata);
        assert!(!paths::package_download_path(&downloads, "demo", ROOT)
            .unwrap()
            .exists());

        let listed = list_installed_packages(&apps).unwrap();
        assert_eq!(
            listed,
            vec![InstalledAppEntry {
                id: "demo".to_string(),
                size_bytes: metadata.total_bytes,
                entry_point: Some("wasm/app.wasm".to_string()),
            }]
        );
        assert_eq!(
            read_entry_module(&apps, "demo", &stored.entry_point).unwrap(),
            wasm
        );
        std::fs::remove_dir_all(apps.parent().unwrap()).unwrap();
    }
    #[test]
    fn rejects_incomplete_staging_and_keeps_it_for_retry() {
        let engine = crate::wasm::engine::global_engine();
        let (downloads, apps) = temp_roots("incomplete");
        stage_contentful(
            &downloads,
            "demo",
            ROOT,
            &[("wasm/app.wasm", &[1u8, 2, 3, 4, 5])],
            &["wasm"],
        );
        // Simulate a crash mid-download: drop the staged file back to a
        // 2-byte part and remove its completion.
        let download_dir = paths::package_download_path(&downloads, "demo", ROOT).unwrap();
        let final_path = paths::package_download_file_path(&download_dir, "wasm/app.wasm").unwrap();
        std::fs::remove_file(&final_path).unwrap();
        std::fs::write(
            paths::package_download_part_path(&download_dir, "wasm/app.wasm").unwrap(),
            [1u8, 2],
        )
        .unwrap();

        let error = install_package_from_download(engine, &downloads, &apps, "demo", ROOT);
        assert!(matches!(error, Err(Error::InvalidDownload(_))));
        assert!(download_dir.exists());
        assert!(!apps.join("demo").exists());
        std::fs::remove_dir_all(downloads.parent().unwrap()).unwrap();
    }

    #[test]
    fn rejects_entries_outside_the_mandatory_subfolders() {
        let engine = crate::wasm::engine::global_engine();
        let (downloads, apps) = temp_roots("layout");
        stage_contentful(
            &downloads,
            "demo",
            ROOT,
            &[
                ("wasm/app.wasm", HELLO),
                ("readme.txt", b"root-level".as_slice()),
            ],
            &["wasm"],
        );

        assert!(matches!(
            install_package_from_download(engine, &downloads, &apps, "demo", ROOT),
            Err(Error::InvalidDownload(_))
        ));
        assert!(!apps.join("demo").exists());
        std::fs::remove_dir_all(downloads.parent().unwrap()).unwrap();
    }

    #[test]
    fn rejects_packages_without_wasm_and_garbage_modules() {
        let engine = crate::wasm::engine::global_engine();
        let (downloads, apps) = temp_roots("nowasm");

        stage_contentful(
            &downloads,
            "demo",
            ROOT,
            &[("assets/a.bin", b"x")],
            &["assets"],
        );
        assert!(matches!(
            install_package_from_download(engine, &downloads, &apps, "demo", ROOT),
            Err(Error::BadModule(_))
        ));

        stage_contentful(
            &downloads,
            "demo-broken",
            ROOT,
            &[("wasm/broken.wasm", b"not wasm")],
            &["wasm"],
        );
        assert!(matches!(
            install_package_from_download(engine, &downloads, &apps, "demo-broken", ROOT),
            Err(Error::BadModule(_))
        ));
        assert!(!apps.join("demo").exists());
        std::fs::remove_dir_all(downloads.parent().unwrap()).unwrap();
    }

    #[test]
    fn reinstall_replaces_previous_contents_and_discards_legacy_file() {
        let engine = crate::wasm::engine::global_engine();
        let (downloads, apps) = temp_roots("reinstall");

        fs::write_app_module(&apps, "demo", b"legacy").unwrap();
        fs::create_app_structure(&apps, "demo").unwrap();
        std::fs::write(
            paths::app_member_path(&apps, "demo", "wasm/old.wasm").unwrap(),
            b"old",
        )
        .unwrap();

        stage_contentful(
            &downloads,
            "demo",
            ROOT,
            &[("wasm/app.wasm", HELLO)],
            &["wasm"],
        );
        let metadata =
            install_package_from_download(engine, &downloads, &apps, "demo", ROOT).unwrap();
        assert_eq!(metadata.entry_point, "wasm/app.wasm");

        let app_dir = paths::app_dir_path(&apps, "demo").unwrap();
        assert!(app_dir.join("wasm/app.wasm").is_file());
        assert!(!app_dir.join("wasm/old.wasm").exists());
        assert!(!paths::app_wasm_path(&apps, "demo").unwrap().exists());
        let listed = list_installed_packages(&apps).unwrap();
        assert_eq!(listed.len(), 1);

        crate::wasm::runner::validate_module(
            engine,
            &read_entry_module(&apps, "demo", &metadata.entry_point).unwrap(),
        )
        .unwrap();
        std::fs::remove_dir_all(downloads.parent().unwrap()).unwrap();
    }

    #[test]
    fn read_entry_module_rejects_non_wasm_paths() {
        let (downloads, apps) = temp_roots("entry");
        let _ = downloads;
        assert!(matches!(
            read_entry_module(&apps, "demo", "../escape.wasm"),
            Err(Error::InvalidPath(_))
        ));
        assert!(matches!(
            read_entry_module(&apps, "demo", "assets/data.bin"),
            Err(Error::InvalidPath(_))
        ));
        assert!(matches!(
            read_entry_module(&apps, "demo", "wasm/missing.wasm"),
            Err(Error::NotFound(_))
        ));
        std::fs::remove_dir_all(apps.parent().unwrap()).unwrap();
    }
}
