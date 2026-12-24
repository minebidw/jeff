/**
 * The package-root VFS: a package name names the root of an app's virtual
 * file system, and every file the app sees resolves against that root.
 *
 * Mirrored by `src-tauri/src/os/pkgpath.rs` — keep the two sides identical.
 * Segment safety reuses `isSafeSegment` from `./appdir` (one definition per
 * language, shared there).
 */

import { isSafeSegment } from "./appdir";

/** Maximum byte length of a package name (`app.com.jeff`); mirrors Rust. */
export const MAX_PACKAGE_NAME_BYTES = 64;

/**
 * Check whether `name` is a valid package name.
 *
 * @param name Candidate package name.
 * @returns `true` iff `name` is 1..=`MAX_PACKAGE_NAME_BYTES` bytes of
 *   dot-separated lowercase alphanumeric segments (e.g. `app.com.jeff`),
 *   with no empty segments (no leading/trailing/double dots).
 */
export function isValidPackageName(name: string): boolean {
  if (name.length === 0 || name.length > MAX_PACKAGE_NAME_BYTES) return false;
  const segments = name.split(".");
  return segments.every((segment) => /^[a-z0-9]+$/.test(segment));
}

/**
 * Resolve a package-VFS path to its canonical form inside the package root.
 *
 * - A leading `/` resolves against the package root; anything else resolves
 *   against the current working folder (`cwd`, WASI style).
 * - `.` and `..` segments are parsed; empty segments are dropped.
 * - Any path that escapes the package root after parsing is rejected.
 * - Every resolved segment must satisfy the same host-safety rules as
 *   installed package entries (`isSafeSegment`).
 *
 * @param path Caller-supplied path (untrusted).
 * @param cwd Current working folder inside the package root; `/`-separated,
 *   rooted form as previously returned by this function. Defaults to `/`.
 * @returns The canonical rooted path (`/`-separated, always starting with
 *   `/`; `/` itself denotes the package root), or `null` when the path is
 *   unsafe or escapes the package root.
 */
export function resolvePackagePath(path: string, cwd = "/"): string | null {
  if (!path.startsWith("/")) {
    const resolvedCwd = resolvePackagePath(cwd, "/");
    if (resolvedCwd === null) return null;
    path = `${resolvedCwd === "/" ? "" : resolvedCwd}/${path}`;
  }

  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0) return null; // escapes the package root
      out.pop();
      continue;
    }
    // A backslash is a path separator on Windows: a segment carrying one
    // would resolve differently on win32 hosts, so it is rejected outright.
    if (segment.includes("\\") || !isSafeSegment(segment)) return null;
    out.push(segment);
  }
  return out.length === 0 ? "/" : `/${out.join("/")}`;
}
