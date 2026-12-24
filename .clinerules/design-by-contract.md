---
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.mts"
  - "**/*.cts"
  - "**/*.js"
  - "**/*.jsx"
  - "**/*.mjs"
  - "**/*.cjs"
  - "**/*.rs"
---

# Design by Contract Function Documentation

Document functions and methods in source comments using **Design by Contract (DbC)** principles. Keep contracts accurate, concise, and synchronized with implementation changes.

## Contract elements

Every documented function should specify the following elements **unless trivial, self-documented by the type signature/code, or non-applicable**:

1. **Preconditions** — Conditions that must always hold when the function is called. Functions may enforce preconditions with assertions in debug mode (e.g. `debug_assert!` in Rust, or debug-guarded assertions in JS/TS).
2. **Parameters** — What each parameter represents, its meaning, structure, units/domain, and role.
3. **Return value** — What is returned, its meaning, and its structure.
4. **Exceptions / Errors / Panics** — Every exception (`@throws` in JS/TS), error variant (`# Errors` in Rust), or panic condition (`# Panics` in Rust) the function may produce under contract.
   - **Fault rule:** Any occurrence of an **unlisted** exception or panic while the function is executing must be treated as a **fault (bug)**, not normal control flow.
5. **Postconditions** — Conditions guaranteed to hold when the function exits normally. May include maintained invariants or invariant equivalence (e.g. output length equals input length; existing entries remain unchanged).

## Omission rule

- Omit any section that adds no information beyond the function name and static types (for example, `@returns` on a `void` function, or restating `id: string` as "the id string").
- Never write boilerplate filler comments just to fill out all five sections.

## TypeScript / JavaScript format (JSDoc / TSDoc)

Use block comments (`/** ... */`) immediately above exported and non-trivial functions.

Minimal example (trivial sections omitted):

```typescript
/**
 * Classify a URL by its file extension.
 * @returns {'markdown'|'html'|'binary'|'asset'|null}
 */
export function classifyByExt(url: string): ExtensionFormat {
```

Full contract example (when preconditions, errors, and postconditions matter):

```typescript
/**
 * Split a byte budget evenly across active buckets, distributing any remainder
 * to the earliest buckets.
 *
 * Preconditions:
 * - `totalBytes` is a non-negative safe integer (`>= 0`).
 * - `bucketCount` is a positive safe integer (`>= 1`).
 *
 * @param totalBytes Total capacity in bytes to allocate.
 * @param bucketCount Number of active buckets receiving a share.
 * @returns Array of length `bucketCount` with non-negative integer allocations.
 * @throws {RangeError} If `totalBytes < 0`, `bucketCount < 1`, or either is not a safe integer.
 *
 * Postconditions:
 * - The sum of returned values equals `totalBytes`.
 * - For all indices `i, j`, `Math.abs(result[i] - result[j]) <= 1`.
 */
export function distributeBudget(totalBytes: number, bucketCount: number): number[] {
```

## Rust format (rustdoc)

Use `///` doc comments with idiomatic rustdoc headings (`# Preconditions`, `# Arguments`, `# Returns`, `# Errors`, `# Panics`, `# Safety`, `# Postconditions`).

```rust
/// Normalize a relative asset path for archive lookup.
///
/// # Preconditions
/// - `raw` must not contain NUL (`'\0'`) bytes (verified via `debug_assert!` in debug builds).
///
/// # Arguments
/// - `raw`: Untrusted relative path string using `/` or `\` separators.
///
/// # Returns
/// Canonical forward-slash path without leading `./` or redundant segments.
///
/// # Errors
/// - Returns `PathError::EscapesRoot` if `..` segments would traverse above the archive root.
/// - Returns `PathError::Empty` if normalization yields an empty path.
///
/// # Panics
/// Never panics on valid UTF-8 inputs. (Any panic is a fault.)
///
/// # Postconditions
/// - The returned string contains no `\` separators, no `..` segments, and no leading `/`.
pub fn normalize_archive_path(raw: &str) -> Result<String, PathError> {
```

- For `unsafe fn`, document all caller-upheld soundness preconditions under `# Safety`.
- When a function has no fallible return and no intentional panics, omit `# Errors` and `# Panics` unless calling out non-panicking behavior is important to callers.
