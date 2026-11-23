//! The process-wide Wasmtime engine.
//!
//! Exactly one engine exists; sandbox hardening configured here applies to
//! every third-party module compiled by the app.

use std::sync::OnceLock;

use wasmtime::{Config, Engine};

use crate::error::Result;

/// Hardening applied to every module compiled by this engine.
pub fn build_config() -> Config {
    let mut config = Config::new();
    // Fuel metering: every third-party module runs on a bounded fuel budget,
    // so runaway loops cannot hang the host (see sandbox::FUEL_PER_RUN).
    config.consume_fuel(true);
    config
}

pub fn build_engine() -> Result<Engine> {
    Ok(Engine::new(&build_config())?)
}

/// One engine per process, created on first use.
pub fn global_engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(|| build_engine().expect("failed to initialize the Wasmtime engine"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_builds_with_fuel_metering() {
        assert!(build_engine().is_ok());
    }
}
