/**
 * Canonical on-disk structure of an installed app, plus the entry-path safety
 * rules for anything living inside an app folder.
 *
 * This module is the TypeScript half of the installation-structure contract
 * (see `docs/architecture.md` § "App installation structure"); Rust mirrors it
 * in `src-tauri/src/os/paths.rs` (`APP_SUBDIRS`, `validate_entry_rel_path`).
 * Keep the two sides identical.
 *
 * The package-root VFS resolver lives in `pkgpath.ts` (mirrored by
 * `src-tauri/src/os/pkgpath.rs`) and reuses `isSafeSegment` from here.
 *
 * Layout:
 *
 *   <apps>/<app-id>/
 *   ├── wasm/      ALL WASM files allowed to run in the WASM sandbox
 *   ├── shaders/   ALL shaders allowed to be compiled/executed on the host GPU
 *   ├── assets/    immutable files read via standard WASI
 *   └── usr/       mutable files read/written via WASI — the ONLY directory
 *                  whose contents the app may change
 */

/** The four subfolders every installed app folder MUST contain. */
export const APP_SUBFOLDERS = ["wasm", "shaders", "assets", "usr"] as const;

/** One of the mandatory app subfolder names. */
export type AppSubfolder = (typeof APP_SUBFOLDERS)[number];

/** Maximum characters of one entry path (host-independent sanity cap). */
export const MAX_ENTRY_LENGTH = 256;
/** Maximum number of `/`-separated segments (directory depth) of an entry. */
export const MAX_ENTRY_SEGMENTS = 16;
/** Maximum characters of a single segment. */
export const MAX_SEGMENT_LENGTH = 128;

/** Windows-reserved device names; rejected as segment stems (case-insensitive). */
const RESERVED_STEMS: ReadonlySet<string> = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/**
 * Check whether one path segment is safe as a file/directory name on every
 * host this app targets. Also used by `pkgpath.ts` to validate the segments
 * of resolved package VFS paths (one definition per language, shared here).
 *
 * @param segment A single `/`-separated path segment (never empty here).
 * @returns `false` when the segment is `.`/`..`, longer than
 *   `MAX_SEGMENT_LENGTH`, contains `\ < > : " | ? *` or control characters,
 *   ends with `.` or a space, or has a Windows-reserved device name as its
 *   stem (e.g. `con`, `CON.txt`, `com1`); `true` otherwise.
 */
export function isSafeSegment(segment: string): boolean {
  if (segment.length === 0 || segment.length > MAX_SEGMENT_LENGTH) return false;
  if (segment === "." || segment === "..") return false;
  if (/[<>:"|?*]/.test(segment)) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(segment)) return false;
  if (segment.endsWith(".") || segment.endsWith(" ")) return false;
  const stem = segment.split(".", 1)[0].toLowerCase();
  return !RESERVED_STEMS.has(stem);
}

/**
 * Check whether `path` is a safe relative entry path inside an app folder.
 *
 * The path is relative to the app folder and `/`-separated (IPFS-style tree
 * paths). Safety means: the entry can never escape the app folder on any
 * host (Windows included) and can never smuggle traversal or device names.
 *
 * @param path Candidate entry path as sent over IPC or read from IPFS trees.
 * @returns `true` iff `path` is non-empty, at most `MAX_ENTRY_LENGTH`
 *   characters, contains no `\`, has no leading/trailing `/`, has at most
 *   `MAX_ENTRY_SEGMENTS` segments, and every segment passes `isSafeSegment`.
 */
export function isSafePackageEntryPath(path: string): boolean {
  if (path.length === 0 || path.length > MAX_ENTRY_LENGTH) return false;
  if (path.includes("\\")) return false;
  if (path.startsWith("/") || path.endsWith("/")) return false;
  const segments = path.split("/");
  if (segments.length > MAX_ENTRY_SEGMENTS) return false;
  return segments.every(isSafeSegment);
}

/**
 * Check whether `value` is exactly one of the mandatory subfolder names.
 *
 * @param value Candidate subfolder name (case-sensitive).
 * @returns `true` iff `value` equals one of `APP_SUBFOLDERS`.
 */
export function isAppSubfolder(value: string): value is AppSubfolder {
  return (APP_SUBFOLDERS as readonly string[]).includes(value);
}

/** Where a package entry lives relative to the app folder structure. */
export interface PackageEntryLocation {
  /** Mandatory subfolder the entry is under, or `null` for unrelated root entries. */
  root: AppSubfolder | null;
  /** Path inside `root` (`""` when the entry is the subfolder itself); the full path when `root` is `null`. */
  rest: string;
}

/**
 * Route a package entry path to its mandatory subfolder.
 *
 * @param path Candidate entry path (validated first).
 * @returns `{ root, rest }` where `root` is the first segment when it is one
 *   of `APP_SUBFOLDERS` (and `rest` is the remainder, possibly `""`), or
 *   `{ root: null, rest: path }` for root entries outside the mandatory
 *   structure (callers decide whether to allow those).
 * @returns `null` when `path` fails `isSafePackageEntryPath`.
 */
export function splitPackageEntry(path: string): PackageEntryLocation | null {
  if (!isSafePackageEntryPath(path)) return null;
  const segments = path.split("/");
  const [first, ...restSegments] = segments;
  if (isAppSubfolder(first)) {
    return { root: first, rest: restSegments.join("/") };
  }
  return { root: null, rest: path };
}
