//! The package-root VFS resolver (mirrored by `src/shared/pkgpath.ts`).
//!
//! A package name names the root of an app's virtual file system; every file
//! the app sees resolves against that root. Segment safety reuses
//! [`crate::os::paths::is_safe_entry_segment`] (one definition per language).

use crate::error::{Error, Result};
use crate::os::paths::is_safe_entry_segment;

/// Maximum byte length of a package name (`app.com.jeff`); mirrors
/// `MAX_PACKAGE_NAME_BYTES` in `src/shared/pkgpath.ts`.
#[allow(dead_code)] // package-root VFS groundwork
pub const MAX_PACKAGE_NAME_BYTES: usize = 64;

/// Validate that `name` is a dot-separated lowercase alphanumeric package
/// name (e.g. `app.com.jeff`), at most [`MAX_PACKAGE_NAME_BYTES`] bytes,
/// without empty segments.
///
/// # Errors
/// - [`Error::InvalidPath`] when the name violates the package-name contract.
#[allow(dead_code)] // package-root VFS groundwork
pub fn validate_package_name(name: &str) -> Result<()> {
    let ok = !name.is_empty()
        && name.len() <= MAX_PACKAGE_NAME_BYTES
        && name.split('.').all(|segment| {
            !segment.is_empty()
                && segment
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        });
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidPath(name.to_string()))
    }
}

/// Resolve a package-VFS path to its canonical form inside the package root.
///
/// - A leading `/` resolves against the package root; anything else resolves
///   against the current working folder (`cwd`, WASI style).
/// - `.` and `..` segments are parsed; empty segments are dropped.
/// - Any path that escapes the package root after parsing is rejected.
/// - Every resolved segment must satisfy the same host-safety rules as
///   installed package entries.
///
/// # Arguments
/// - `path`: Caller-supplied path (untrusted).
/// - `cwd`: Current working folder inside the package root, `/`-separated,
///   rooted form as previously returned by this function; defaults to `/`.
///
/// # Returns
/// The canonical rooted path (`/` denotes the package root), or `None` when
/// the path is unsafe or escapes the package root.
#[must_use]
#[allow(dead_code)] // package-root VFS groundwork
pub fn resolve_package_path(path: &str, cwd: Option<&str>) -> Option<String> {
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        let cwd = resolve_package_path(cwd.unwrap_or("/"), None)?;
        if cwd == "/" {
            format!("/{path}")
        } else {
            format!("{cwd}/{path}")
        }
    };

    let mut out: Vec<&str> = Vec::new();
    for segment in path.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            if out.is_empty() {
                return None; // escapes the package root
            }
            out.pop();
            continue;
        }
        // A backslash is a path separator on Windows: a segment carrying one
        // would resolve differently on win32 hosts, so it is rejected outright.
        if segment.contains('\\') || !is_safe_entry_segment(segment) {
            return None;
        }
        out.push(segment);
    }
    Some(if out.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", out.join("/"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn package_names_mirror_ts_policy() {
        for ok in ["a", "app", "app.com.jeff", "a1.b2.c3"] {
            assert!(validate_package_name(ok).is_ok(), "{ok:?} should be valid");
        }
        for bad in [
            "",
            "App.com",
            "app_com",
            ".app",
            "app.",
            "app..com",
            "app.cГ¶m",
        ] {
            assert!(
                validate_package_name(bad).is_err(),
                "{bad:?} should be invalid"
            );
        }
        let cap = format!("{}a", "a1.".repeat(21));
        assert_eq!(cap.len(), MAX_PACKAGE_NAME_BYTES);
        assert!(validate_package_name(&cap).is_ok());
        assert!(validate_package_name(&format!("{cap}x")).is_err());
    }

    #[test]
    fn resolution_mirror_ts_policy() {
        assert_eq!(
            resolve_package_path("/wasm/app.wasm", None).as_deref(),
            Some("/wasm/app.wasm")
        );
        assert_eq!(resolve_package_path("/", None).as_deref(), Some("/"));
        assert_eq!(
            resolve_package_path("app.wasm", Some("/wasm")).as_deref(),
            Some("/wasm/app.wasm")
        );
        assert_eq!(
            resolve_package_path("../sibling.txt", Some("/assets/textures")).as_deref(),
            Some("/assets/sibling.txt")
        );
        assert_eq!(
            resolve_package_path("..", Some("/assets")).as_deref(),
            Some("/")
        );
        assert_eq!(resolve_package_path("/assets/../../escape", None), None);
    }

    #[test]
    fn canonical_dirs_mirror_ts_policy() {
        for path in [
            "/wasm/app.wasm",
            "/assets/textures/rock.png",
            "/usr/save.dat",
        ] {
            assert_eq!(resolve_package_path(path, None).as_deref(), Some(path));
        }
        assert_eq!(
            resolve_package_path("/assets/a\\b.png", None),
            None,
            "backslash segments are rejected outright"
        );
        assert_eq!(
            resolve_package_path("/assets/..%2Fescape", None).as_deref(),
            Some("/assets/..%2Fescape"),
            "traversal parsing is exact: encoded dots stay literal"
        );
    }

    #[test]
    fn pbt_pops_beyond_depth_reject() {
        // Deterministic pseudo-property: repeated pops must eventually reject.
        let mut cwd = "/assets/textures".to_string();
        for _ in 0..8 {
            match resolve_package_path("..", Some(&cwd)) {
                Some(next) => cwd = next,
                None => return,
            }
        }
        panic!("repeated .. must eventually escape and be rejected");
    }

    #[test]
    fn pbt_relative_equals_absolute_form() {
        for (cwd, rel) in [("/wasm", "app.wasm"), ("/assets", "textures/rock.png")] {
            let absolute = format!("{cwd}/{rel}");
            assert_eq!(
                resolve_package_path(rel, Some(cwd)),
                resolve_package_path(&absolute, None)
            );
        }
    }

    #[test]
    fn pbt_resolution_is_canonical_and_root_stable() {
        for path in ["/usr/./save.dat", "//usr///x", "/usr/nested/../x"] {
            let resolved = resolve_package_path(path, None).unwrap();
            assert_eq!(resolve_package_path(&resolved, None).unwrap(), resolved);
        }
    }
}
