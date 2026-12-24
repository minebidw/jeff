import { isValidAddress } from "../blockchain/payments";
import { validateCid } from "../ipfs/gateway";
import { isCanonicalCidString } from "../shared/downloadsValidate";
import type { AppManifest, AppPackageManifest, CapsuleImage } from "../shared/types";

export class ManifestError extends Error {}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-fA-F]{64}$/;
const WEI_RE = /^\d+$/;

/**
 * Parse and validate an untrusted manifest (e.g. fetched from IPFS).
 * Every field is checked here so downstream code can trust the shape.
 */
export function parseAppManifest(raw: unknown): AppManifest {
  if (typeof raw !== "object" || raw === null) {
    throw new ManifestError("manifest must be a JSON object");
  }
  const m = raw as Record<string, unknown>;
  const str = (field: string): string => {
    const v = m[field];
    if (typeof v !== "string" || v.length === 0) {
      throw new ManifestError(`manifest.${field} must be a non-empty string`);
    }
    return v;
  };

  const id = str("id");
  if (!ID_RE.test(id)) {
    throw new ManifestError(`manifest.id is not a safe identifier: ${id}`);
  }
  const name = str("name");
  const version = str("version");
  if (!VERSION_RE.test(version)) {
    throw new ManifestError(`manifest.version must be MAJOR.MINOR.PATCH: ${version}`);
  }
  const wasmCid = str("wasmCid");
  if (!validateCid(wasmCid)) {
    throw new ManifestError(`manifest.wasmCid is not a valid CID: ${wasmCid}`);
  }
  const paymentAddress = str("paymentAddress");
  if (!isValidAddress(paymentAddress)) {
    throw new ManifestError(`manifest.paymentAddress is not a valid address: ${paymentAddress}`);
  }
  const priceWei = str("priceWei");
  if (!WEI_RE.test(priceWei)) {
    throw new ManifestError(`manifest.priceWei must be a non-negative integer (wei): ${priceWei}`);
  }

  const manifest: AppManifest = { id, name, version, wasmCid, paymentAddress, priceWei };
  if (m.wasmSha256 !== undefined) {
    if (typeof m.wasmSha256 !== "string" || !SHA256_RE.test(m.wasmSha256)) {
      throw new ManifestError("manifest.wasmSha256 must be a 64-char hex digest");
    }
    manifest.wasmSha256 = m.wasmSha256;
  }
  return manifest;
}

/** Maximum number of capsule images accepted in one package manifest. */
const MAX_CAPSULES = 64;
/** Maximum accepted pixel dimension (width/height) of a capsule image. */
const MAX_CAPSULE_DIMENSION = 100_000;

/**
 * Check whether `value` is a non-empty string.
 *
 * @param value Untrusted value.
 * @returns `true` iff `value` is a string with at least one character.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * Parse one untrusted capsule image.
 *
 * @param raw Candidate capsule object (unknown shape).
 * @param index Position in the manifest's capsule array (error messages only).
 * @returns A validated `CapsuleImage` carrying only known fields.
 * @throws {ManifestError} If `raw` is not an object, `cid` is not a canonical
 *   CID, or the optional `kind`/`width`/`height` fields violate their
 *   contracts (non-empty string; positive safe integers up to
 *   `MAX_CAPSULE_DIMENSION`).
 */
function parseCapsule(raw: unknown, index: number): CapsuleImage {
  if (typeof raw !== "object" || raw === null) {
    throw new ManifestError(`manifest.capsules[${index}] must be an object`);
  }
  const c = raw as Record<string, unknown>;
  if (!isCanonicalCidString(c.cid)) {
    throw new ManifestError(`manifest.capsules[${index}].cid is not a canonical CID`);
  }
  const capsule: CapsuleImage = { cid: c.cid };
  if (c.kind !== undefined) {
    if (!isNonEmptyString(c.kind)) {
      throw new ManifestError(`manifest.capsules[${index}].kind must be a non-empty string`);
    }
    capsule.kind = c.kind;
  }
  for (const field of ["width", "height"] as const) {
    const v = c[field];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > MAX_CAPSULE_DIMENSION) {
      throw new ManifestError(
        `manifest.capsules[${index}].${field} must be a positive integer <= ${MAX_CAPSULE_DIMENSION}`,
      );
    }
    capsule[field] = v;
  }
  return capsule;
}

/**
 * Parse and validate an untrusted package manifest (the folder-based flow's
 * manifest per `docs/architecture.md` § "Manifest specification").
 * Unknown fields are dropped; every kept field is strictly validated so
 * downstream code can trust the shape.
 *
 * @param raw Parsed JSON of unknown shape.
 * @returns A validated `AppPackageManifest` with only known fields present.
 * @throws {ManifestError} If `raw` is not an object, `packageCid` is missing
 *   or not canonically round-trippable through multiformats, the optional
 *   `id` is not a file-name-safe slug, `version` is not SemVer, the optional
 *   name variants/`description` are not non-empty strings, `capsules` is not
 *   an array of at most 64 valid capsule objects, or `packageSha256` is not a
 *   64-char hex digest.
 *
 * Postconditions:
 * - `packageCid` parses as a CID and its canonical string form round-trips.
 * - The result contains no fields beyond those declared by
 *   `AppPackageManifest`.
 */
export function parseAppPackageManifest(raw: unknown): AppPackageManifest {
  if (typeof raw !== "object" || raw === null) {
    throw new ManifestError("manifest must be a JSON object");
  }
  const m = raw as Record<string, unknown>;

  const packageCid = m.packageCid;
  if (!isCanonicalCidString(packageCid)) {
    throw new ManifestError(
      `manifest.packageCid must be a canonical CID string, got ${JSON.stringify(packageCid) ?? "undefined"}`,
    );
  }
  const manifest: AppPackageManifest = { packageCid };

  if (m.id !== undefined) {
    if (typeof m.id !== "string" || !ID_RE.test(m.id)) {
      throw new ManifestError(`manifest.id is not a safe identifier: ${String(m.id)}`);
    }
    manifest.id = m.id;
  }
  if (m.version !== undefined) {
    if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) {
      throw new ManifestError(`manifest.version must be MAJOR.MINOR.PATCH: ${String(m.version)}`);
    }
    manifest.version = m.version;
  }
  for (const field of ["name", "shortName", "fullName", "description"] as const) {
    const v = m[field];
    if (v === undefined) continue;
    if (!isNonEmptyString(v)) {
      throw new ManifestError(`manifest.${field} must be a non-empty string`);
    }
    manifest[field] = v;
  }
  if (m.capsules !== undefined) {
    if (!Array.isArray(m.capsules) || m.capsules.length > MAX_CAPSULES) {
      throw new ManifestError(
        `manifest.capsules must be an array of at most ${MAX_CAPSULES} capsule objects`,
      );
    }
    manifest.capsules = m.capsules.map((capsule, index) => parseCapsule(capsule, index));
  }
  if (m.packageSha256 !== undefined) {
    if (typeof m.packageSha256 !== "string" || !SHA256_RE.test(m.packageSha256)) {
      throw new ManifestError("manifest.packageSha256 must be a 64-char hex digest");
    }
    manifest.packageSha256 = m.packageSha256;
  }
  return manifest;
}
