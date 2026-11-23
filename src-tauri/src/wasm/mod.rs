//! Third-party app boundary: compile, sandbox and execute WASM modules.
//!
//! Everything that touches untrusted modules lives here. Keep this module
//! small and review-heavy: it is the security core of the application.

pub mod engine;
pub mod runner;
pub mod sandbox;
