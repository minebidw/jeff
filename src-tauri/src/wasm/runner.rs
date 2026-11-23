//! Loads, validates and executes third-party WASM modules.

use wasmtime::{Instance, Module, Store, StoreLimits};

use super::sandbox;
use crate::error::{Error, Result};

/// A third-party app held in memory between `start_app` and `stop_app`.
pub struct RunningApp {
    #[allow(dead_code)] // kept alive so the instance stays usable
    store: Store<StoreLimits>,
    #[allow(dead_code)]
    instance: Instance,
}

/// Compile-check a module *before* it is allowed anywhere near the disk.
pub fn validate_module(engine: &wasmtime::Engine, bytes: &[u8]) -> Result<()> {
    Module::new(engine, bytes)?;
    Ok(())
}

/// Compile a module and instantiate it inside a fresh sandboxed store.
///
/// Third-party apps start with zero capabilities: no host imports, no WASI.
pub fn spawn(engine: &wasmtime::Engine, bytes: &[u8]) -> Result<RunningApp> {
    let module = Module::new(engine, bytes)?;
    let mut store = sandbox::new_store(engine)?;
    let instance = Instance::new(&mut store, &module, &[])?;
    Ok(RunningApp { store, instance })
}

/// Run the module's `_start` export (WASI-style convention).
///
/// Only a `() -> ()` `_start` is accepted; anything else is rejected so a
/// module can never surprise the host with an unexpected signature.
pub fn start(app: &mut RunningApp) -> Result<String> {
    match app.instance.get_typed_func::<(), ()>(&mut app.store, "_start") {
        Ok(start_fn) => start_fn.call(&mut app.store, ())?,
        Err(_) => {
            return Err(Error::BadModule(
                "module does not export a () -> () `_start` function".to_string(),
            ));
        }
    }
    Ok("completed".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wasm::engine;

    /// `(module (func (export "_start")))`
    const HELLO: &[u8] = br#"(module (func (export "_start")))"#;

    #[test]
    fn validates_and_runs_trivial_module() {
        let engine = engine::global_engine();
        validate_module(engine, HELLO).expect("trivial module should validate");
        let mut app = spawn(engine, HELLO).expect("trivial module should spawn");
        assert_eq!(start(&mut app).expect("run should succeed"), "completed");
    }

    #[test]
    fn rejects_garbage_bytes() {
        let engine = engine::global_engine();
        assert!(validate_module(engine, b"not wasm").is_err());
    }

    #[test]
    fn rejects_module_without_start() {
        let engine = engine::global_engine();
        let mut app = spawn(engine, br#"(module (func (export "other")))"#).expect("should spawn");
        assert!(matches!(start(&mut app), Err(Error::BadModule(_))));
    }
}
