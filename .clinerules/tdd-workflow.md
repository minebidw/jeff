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

# Test-Driven Development (TDD) Workflow

Follow a disciplined Test-Driven Development workflow when adding features, fixing bugs, or refactoring.

## Feature addition workflow (Red → Green)

Follow these four steps in order for every new feature or behavioral change:

1. **Write the test first (Red):** Add a focused test (or property test) that specifies and verifies the expected behavior of the feature to be added.
2. **Verify the expected failure:** Run the new test and confirm that it **fails for the expected reason**—i.e., because the feature is not yet implemented, not because of a syntax error, missing import, broken fixture, or unrelated setup issue.
   - Note: In statically typed languages (Rust / TypeScript), a minimal stub signature or `todo!()` / `throw new Error('not implemented')` may be introduced first if needed so the test compiles and fails on the behavioral assertion rather than a missing symbol.
3. **Implement the feature (Green):** Implement the feature to satisfy the spirit and contract of the requirement.
   - Aim faithfully for the intended behavior, but **perfection is not required in this step**—pragmatic or rough initial code is acceptable while getting to green.
4. **Verify the test passes:** Re-run the new test and the relevant existing test suite to confirm the new test succeeds and no regressions were introduced.

## Bug fix workflow

Treat bug fixes with the same discipline:

1. Write a minimal regression test reproducing the fault (or capturing the failing property-test seed/counterexample).
2. Confirm the test fails before the fix.
3. Fix the root cause.
4. Confirm the regression test and full suite pass.

## Refactoring and non-feature work

- **Do not modify existing tests during refactoring** or other work that does not add or change features (cleanup, performance optimization, internal restructuring, documentation updates).
- Existing tests serve as the behavioral contract and regression safety net during refactoring; run them before and after refactoring to verify behavior is preserved.
- If a refactoring appears to require changing test assertions, pause and check whether the tests are overly coupled to private internals or whether the refactoring is unintentionally altering observable behavior.

## Verification discipline

- Never claim a TDD step passed without actually running the test command and checking its output and exit status.
- In Rust + TypeScript projects, run tests on both sides of any changed interface (`cargo test` and the Node/TS test runner) after rebuilding shared bindings.
