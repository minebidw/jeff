/** Integrity checks for downloaded WASM modules. */

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** True when `bytes` hash to `expectedHex` (case-insensitive). */
export async function sha256HexMatches(expectedHex: string, bytes: Uint8Array): Promise<boolean> {
  return (await sha256Hex(bytes)) === expectedHex.toLowerCase();
}
