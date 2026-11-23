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
