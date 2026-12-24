/**
 * Raw-block retrieval over `@helia/verified-fetch`.
 *
 * verified-fetch is the network trust boundary: every byte is verified
 * against the requesting CID before it reaches jeff. This module only adds
 * the `Accept: application/vnd.ipld.raw` negotiation and defensive response
 * handling (status/content-length checks, bounded sizes) so the blockstore
 * adapter can stay thin.
 */

/** `Accept` header value that asks verified-fetch for a raw UnixFS block. */
export const RAW_BLOCK_ACCEPT = "application/vnd.ipld.raw";

/** Hard cap on one verified-fetch raw block; UnixFS leaves are far smaller. */
export const MAX_RAW_BLOCK_BYTES = 4 * 1024 * 1024;

/**
 * Build verified-fetch request options that negotiate raw-block responses.
 *
 * @param signal Optional abort signal forwarded to the fetch.
 * @returns Request options carrying the raw-block `Accept` header.
 */
export function rawBlockRequestOptions(signal?: AbortSignal): {
  headers: Record<string, string>;
  signal?: AbortSignal;
} {
  return {
    headers: { accept: RAW_BLOCK_ACCEPT },
    ...(signal !== undefined ? { signal } : {}),
  };
}

/**
 * Read and bound-check one raw block from a verified-fetch response.
 *
 * @param response The verified-fetch response (already CID-verified upstream).
 * @param cid CID string the block was requested with (error messages only).
 * @param signal Optional abort signal; aborted reads reject with an
 *   `AbortError`-named `Error`.
 * @returns The raw block bytes.
 * @throws {Error} On a non-OK response, a missing or oversized
 *   `Content-Length` (above `MAX_RAW_BLOCK_BYTES`), a size mismatch between
 *   `Content-Length` and the received bytes, or an aborted read.
 */
export async function readRawBlockResponse(
  response: Response,
  cid: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (!response.ok) {
    throw new Error(`verified-fetch returned ${response.status} for ${cid}`);
  }
  const declared = response.headers.get("content-length");
  if (declared === null) {
    throw new Error(`verified-fetch response for ${cid} has no content-length`);
  }
  const declaredLength = Number(declared);
  if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
    throw new Error(`verified-fetch response for ${cid} has an unusable content-length: ${declared}`);
  }
  if (declaredLength > MAX_RAW_BLOCK_BYTES) {
    throw new Error(
      `verified-fetch block for ${cid} exceeds ${MAX_RAW_BLOCK_BYTES} bytes (content-length ${declaredLength})`,
    );
  }

  const buffer = await response.arrayBuffer();
  if (signal?.aborted) {
    const error = new Error("raw block read was aborted");
    error.name = "AbortError";
    throw error;
  }
  if (buffer.byteLength !== declaredLength) {
    throw new Error(
      `verified-fetch block for ${cid} has ${buffer.byteLength} bytes; content-length declared ${declaredLength}`,
    );
  }
  return new Uint8Array(buffer);
}
