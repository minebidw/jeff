//! Filesystem layout resolution — the only place that knows where things
//! live on disk, plus the path-traversal defense for app identifiers.

use std::path::{Path, PathBuf};

use crate::error::{Error, Result};

/// Validate an app id before it is ever used to build a path.
///
/// Ids arrive from untrusted manifests over IPC, but they name files on disk,
/// so only simple file-name-safe slugs are accepted.
pub fn validate_app_id(app_id: &str) -> Result<()> {
    let ok = !app_id.is_empty()
        && app_id.len() <= 64
        && !app_id.starts_with('.')
        && app_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidAppId(app_id.to_string()))
    }
}

pub fn wasm_file_name(app_id: &str) -> String {
    format!("{app_id}.wasm")
}

/// `<apps_dir>/<app_id>.wasm`, refusing ids that could escape `apps_dir`.
pub fn app_wasm_path(apps_dir: &Path, app_id: &str) -> Result<PathBuf> {
    validate_app_id(app_id)?;
    Ok(apps_dir.join(wasm_file_name(app_id)))
}

// ── Folder-based install groundwork ─────────────────────────────────────────
// Contracts for the folder-based install flow (docs/architecture.md §
// "Target flow: discovery → license → install → run").

/// The four mandatory subfolders of every installed app folder
/// (`<apps>/<id>/{wasm,shaders,assets,usr}`); mirrored in TypeScript by
/// `src/shared/appdir.ts` (`APP_SUBFOLDERS`). Keep the two sides identical.
pub const APP_SUBDIRS: [&str; 4] = ["wasm", "shaders", "assets", "usr"];

/// Maximum byte length of a package entry path; mirrors `MAX_ENTRY_LENGTH`
/// in `src/shared/appdir.ts`.
pub const MAX_ENTRY_BYTES: usize = 256;
/// Maximum segment count of a package entry path; mirrors
/// `MAX_ENTRY_SEGMENTS` in `src/shared/appdir.ts`.
pub const MAX_ENTRY_SEGMENTS: usize = 16;
/// Maximum byte length of one path segment; mirrors `MAX_SEGMENT_LENGTH`
/// in `src/shared/appdir.ts`.
pub const MAX_SEGMENT_BYTES: usize = 128;

/// `<apps_dir>/<app_id>` — one app's install folder, refusing ids that could
/// escape `apps_dir`.
///
/// # Errors
/// - [`Error::InvalidAppId`] if `app_id` fails [`validate_app_id`].
///
/// # Postconditions
/// - The returned path is a single child directory of `apps_dir`.
pub fn app_dir_path(apps_dir: &Path, app_id: &str) -> Result<PathBuf> {
    validate_app_id(app_id)?;
    Ok(apps_dir.join(app_id))
}

/// `<apps_dir>/<app_id>/<subdir>` for one of the mandatory subfolders.
///
/// # Errors
/// - [`Error::InvalidAppId`] if `app_id` fails [`validate_app_id`].
/// - [`Error::InvalidPath`] if `subdir` is not in [`APP_SUBDIRS`].
///
/// # Postconditions
/// - The returned path lies directly inside the app folder.
#[allow(dead_code)] // folder-install groundwork
pub fn app_subdir_path(apps_dir: &Path, app_id: &str, subdir: &str) -> Result<PathBuf> {
    if !APP_SUBDIRS.contains(&subdir) {
        return Err(Error::InvalidPath(subdir.to_string()));
    }
    Ok(app_dir_path(apps_dir, app_id)?.join(subdir))
}

/// File name of the metadata record inside an installed app folder
/// (`<apps>/<id>/app.json`), written by the folder-based install flow.
pub const APP_METADATA_FILE: &str = "app.json";

/// `<apps_dir>/<app_id>/app.json` — one installed app's metadata record.
///
/// # Errors
/// - [`Error::InvalidAppId`] if `app_id` fails [`validate_app_id`].
///
/// # Postconditions
/// - The returned path lies directly inside the app folder.
pub fn app_metadata_path(apps_dir: &Path, app_id: &str) -> Result<PathBuf> {
    Ok(app_dir_path(apps_dir, app_id)?.join(APP_METADATA_FILE))
}

/// `<apps_dir>/<app_id>/<rel>` for a validated app-folder-relative member path.
///
/// Unlike [`app_entry_path`] this takes the full member path (e.g.
/// `wasm/app.wasm`) rather than a split `subdir`/`rel` pair.
///
/// # Errors
/// - [`Error::InvalidAppId`] / [`Error::InvalidPath`] per [`app_dir_path`]
///   and [`validate_entry_rel_path`].
///
/// # Postconditions
/// - The returned path lies inside the app folder.
pub fn app_member_path(apps_dir: &Path, app_id: &str, rel: &str) -> Result<PathBuf> {
    validate_entry_rel_path(rel)?;
    Ok(app_dir_path(apps_dir, app_id)?.join(rel))
}

/// `<apps_dir>/<app_id>/<subdir>/<rel>` for a validated package entry.
///
/// # Errors
/// - [`Error::InvalidAppId`] / [`Error::InvalidPath`] per
///   [`app_subdir_path`] and [`validate_entry_rel_path`].
///
/// # Postconditions
/// - The returned path lies inside the app folder.
#[allow(dead_code)] // folder-install groundwork
pub fn app_entry_path(apps_dir: &Path, app_id: &str, subdir: &str, rel: &str) -> Result<PathBuf> {
    validate_entry_rel_path(rel)?;
    Ok(app_subdir_path(apps_dir, app_id, subdir)?.join(rel))
}

/// Validate a `/`-separated relative entry path inside an app folder.
///
/// The policy is identical to `isSafePackageEntryPath` in
/// `src/shared/appdir.ts`, so an entry validated on either side is safe on
/// both. Safety means the entry can never escape the app folder on any host.
///
/// # Errors
/// - [`Error::InvalidPath`] when `rel` is empty, longer than
///   [`MAX_ENTRY_BYTES`], contains a backslash, starts or ends with `/`, has
///   more than [`MAX_ENTRY_SEGMENTS`] segments, or any segment is empty,
///   `.`/`..`, longer than [`MAX_SEGMENT_BYTES`], contains `\ < > : " | ? *`
///   or a control character, ends with `.` or a space, or has a
///   Windows-reserved device name as its stem (`con`, `CON.txt`, `com1`, ...).
///
/// # Postconditions
/// - On success, joining `rel` under any directory cannot escape that
///   directory: it contains no separators other than `/`, no `..` components,
///   no drive letters, and no absolute prefix.
pub fn validate_entry_rel_path(rel: &str) -> Result<()> {
    let ok = !rel.is_empty()
        && rel.len() <= MAX_ENTRY_BYTES
        && !rel.contains('\\')
        && !rel.starts_with('/')
        && !rel.ends_with('/')
        && rel.split('/').count() <= MAX_ENTRY_SEGMENTS
        && rel.split('/').all(is_safe_entry_segment);
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidPath(rel.to_string()))
    }
}

/// One `/`-separated segment of a package entry path is safe as a file or
/// directory name on every host jeff targets. Mirrors `isSafeSegment` in
/// `src/shared/appdir.ts`; also used by [`super::pkgpath`] to validate the
/// segments of resolved package VFS paths.
pub(crate) fn is_safe_entry_segment(segment: &str) -> bool {
    if segment.is_empty() || segment.len() > MAX_SEGMENT_BYTES {
        return false;
    }
    if segment == "." || segment == ".." {
        return false;
    }
    if segment
        .chars()
        .any(|c| matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
    {
        return false;
    }
    if segment.chars().any(|c| c < ' ' || c == '\u{7f}') {
        return false;
    }
    if segment.ends_with('.') || segment.ends_with(' ') {
        return false;
    }
    !is_windows_reserved_stem(segment)
}

/// Windows-reserved device names (`con`, `prn`, `aux`, `nul`,
/// `com1`-`com9`, `lpt1`-`lpt9`), applied case-insensitively to the part of a
/// segment before its first `.`.
fn is_windows_reserved_stem(segment: &str) -> bool {
    let stem = segment.split('.').next().unwrap_or("").to_ascii_lowercase();
    if matches!(stem.as_str(), "con" | "prn" | "aux" | "nul") {
        return true;
    }
    for prefix in ["com", "lpt"] {
        if let Some(rest) = stem.strip_prefix(prefix) {
            if rest.len() == 1
                && rest
                    .chars()
                    .next()
                    .is_some_and(|c| ('1'..='9').contains(&c))
            {
                return true;
            }
        }
    }
    false
}

/// Validate an untrusted staging token derived from a canonical CID.
///
/// Stage directories deliberately accept only the canonical string form of a
/// CID, as produced by the TypeScript multiformats parser: ASCII alphanumeric,
/// 8..=100 bytes, and no separators. The application layer retains the parsed
/// CID; this lexical validation prevents directory traversal.
///
/// # Errors
/// - [`Error::InvalidPath`] when empty/too long or not ASCII alphanumeric.
pub fn validate_package_cid(cid: &str) -> Result<()> {
    if cid.len() < 8 || cid.len() > 100 || !cid.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(Error::InvalidPath(cid.to_string()));
    }
    Ok(())
}

/// `<downloads_dir>/<app_id>/<package_cid>` — one crash-resumable download.
///
/// # Errors
/// - [`Error::InvalidAppId`] / [`Error::InvalidPath`] if either token fails
///   validation.
///
/// # Postconditions
/// - The returned path has exactly two safe components beneath `downloads_dir`.
pub fn package_download_path(
    downloads_dir: &Path,
    app_id: &str,
    package_cid: &str,
) -> Result<PathBuf> {
    validate_app_id(app_id)?;
    validate_package_cid(package_cid)?;
    Ok(downloads_dir.join(app_id).join(package_cid))
}

/// `<download_dir>/files` — the package-root image.
pub fn package_files_path(download_dir: &Path) -> Result<PathBuf> {
    Ok(download_dir.join("files"))
}

/// `<download_dir>/files/<rel>` for a validated package entry.
///
/// # Errors
/// - [`Error::InvalidPath`] when `rel` fails entry-path validation.
pub fn package_download_file_path(download_dir: &Path, rel: &str) -> Result<PathBuf> {
    validate_entry_rel_path(rel)?;
    Ok(package_files_path(download_dir)?.join(rel))
}

/// `<download_dir>/files/<rel>.part` for a validated package entry.
///
/// # Errors
/// - [`Error::InvalidPath`] when `rel` fails entry-path validation.
pub fn package_download_part_path(download_dir: &Path, rel: &str) -> Result<PathBuf> {
    let mut file = package_download_file_path(download_dir, rel)?.into_os_string();
    file.push(".part");
    Ok(PathBuf::from(file))
}

#[cfg(test)]
mod folder_paths_tests {
    use super::*;

    #[test]
    fn app_subdirs_are_canonical() {
        assert_eq!(APP_SUBDIRS, ["wasm", "shaders", "assets", "usr"]);
        let dir = Path::new("/data/apps");
        for sub in APP_SUBDIRS {
            let path = app_subdir_path(dir, "demo", sub).unwrap();
            assert_eq!(path, PathBuf::from(format!("/data/apps/demo/{sub}")));
        }
        assert!(app_subdir_path(dir, "demo", "bin").is_err());
        assert!(app_subdir_path(dir, "demo", "../wasm").is_err());
        assert!(app_subdir_path(dir, "../evil", "wasm").is_err());
    }

    #[test]
    fn entry_rel_paths_mirror_ts_policy() {
        for ok in [
            "app.wasm",
            "deep/nested/level.wasm",
            "textures/rock.png",
            ".hidden",
            ".config/app.cfg",
        ] {
            assert!(validate_entry_rel_path(ok).is_ok(), "should accept {ok:?}");
        }
        for bad in [
            "",
            "/",
            "/app.wasm",
            "app.wasm/",
            "..",
            "../escape",
            "wasm/../escape",
            "wasm/./x",
            "wasm//x",
            "wasm\\x",
            "C:/wasm/x",
            "assets/a<b.png",
            "assets/a\"b.png",
            "assets/a|b.png",
            "assets/a?b.png",
            "assets/a*b.png",
            "assets/a:b.png",
            "con",
            "CON.txt",
            "com1.dat",
            "lpt9.prn",
            "trailing. ",
            "trailing.",
            "assets/a\u{0}b",
        ] {
            assert!(
                validate_entry_rel_path(bad).is_err(),
                "should reject {bad:?}"
            );
        }
        let long_segment = format!("assets/{}.png", "a".repeat(129));
        assert!(validate_entry_rel_path(&long_segment).is_err());
        let long_path = format!("assets/{}", "a".repeat(250));
        assert!(validate_entry_rel_path(&long_path).is_err());
        let deep = (0..17)
            .map(|i| format!("s{i}"))
            .collect::<Vec<_>>()
            .join("/");
        assert!(validate_entry_rel_path(&deep).is_err());
    }

    #[test]
    fn entry_paths_stay_inside_app_dir() {
        let dir = Path::new("/data/apps");
        let path = app_entry_path(dir, "demo", "assets", "textures/rock.png").unwrap();
        assert_eq!(
            path,
            PathBuf::from("/data/apps/demo/assets/textures/rock.png")
        );
        assert!(app_entry_path(dir, "demo", "assets", "../escape").is_err());
        assert!(app_entry_path(dir, "demo", "bin", "x").is_err());
        assert!(app_entry_path(dir, "../evil", "wasm", "x").is_err());
    }

    #[test]
    fn package_cids_and_download_paths_stay_safe() {
        let cid = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
        assert!(validate_package_cid(cid).is_ok());
        assert!(validate_package_cid("../evil").is_err());
        assert!(validate_package_cid("short").is_err());
        assert!(validate_package_cid("has/slash").is_err());
        let dir = Path::new("/data/downloads");
        assert_eq!(
            package_download_path(dir, "demo", cid).unwrap(),
            PathBuf::from(format!("/data/downloads/demo/{cid}"))
        );
        assert!(package_download_path(dir, "../evil", cid).is_err());
        let download_dir = package_download_path(dir, "demo", cid).unwrap();
        assert_eq!(
            package_download_file_path(&download_dir, "wasm/app.wasm").unwrap(),
            download_dir.join("files").join("wasm/app.wasm")
        );
        assert_eq!(
            package_download_part_path(&download_dir, "wasm/app.wasm").unwrap(),
            download_dir.join("files").join("wasm/app.wasm.part")
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_simple_ids() {
        assert!(validate_app_id("hello-app_1").is_ok());
    }

    #[test]
    fn rejects_traversal_and_separators() {
        assert!(validate_app_id("../evil").is_err());
        assert!(validate_app_id("a/b").is_err());
        assert!(validate_app_id(r"a\b").is_err());
        assert!(validate_app_id("..").is_err());
        assert!(validate_app_id(".hidden").is_err());
        assert!(validate_app_id("").is_err());
    }

    #[test]
    fn wasm_path_stays_inside_apps_dir() {
        let dir = Path::new("/data/apps");
        assert_eq!(
            app_wasm_path(dir, "demo").unwrap(),
            PathBuf::from("/data/apps/demo.wasm")
        );
        assert!(app_wasm_path(dir, "../../evil").is_err());
    }
}
