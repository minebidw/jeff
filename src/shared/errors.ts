/**
 * Error classes that classify failure modes for callers.
 */

/**
 * Error for conditions that must be impossible in a correct production run —
 * i.e. the fault is in jeff's own TypeScript, not in untrusted input, the
 * network, the chain, or the Rust backend.
 *
 * Throw (or catch and inspect) `BugIndicatingError` to make violated internal
 * invariants loud instead of letting them masquerade as ordinary runtime
 * failures. Typical uses:
 *
 * - Preconditions of internal helpers that only same-codebase callers invoke.
 * - Unreachable branches (e.g. an argument the type system cannot rule out).
 * - Internal bookkeeping invariants that no external input can affect.
 *
 * Conditions that can legitimately occur in production — malformed manifests,
 * untrusted IPC payloads, gateway failures, contract reverts — must NOT use
 * this class; they keep plain `Error`s (or their domain error types) because
 * they are expected, recoverable outcomes.
 *
 * `BugIndicatingError` is not recoverable by retry: if you catch one, the
 * right response is to log/report the bug, never to continue as if the
 * invariant held.
 */
export class BugIndicatingError extends Error {
  /**
   * @param message Human-readable description of the violated invariant;
   *   defaults to a generic notice when the call site has nothing better.
   */
  constructor(message = "An unexpected bug occurred.") {
    super(message);
    this.name = "BugIndicatingError";
  }
}
