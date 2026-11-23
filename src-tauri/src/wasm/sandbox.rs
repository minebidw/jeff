//! Resource limits applied to every untrusted module.

use wasmtime::{Store, StoreLimits, StoreLimitsBuilder};

use crate::error::Result;

/// Hard caps for the sandbox container. Tune deliberately; do not raise these
/// without updating `tests/security` expectations.
pub const MAX_MEMORY_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_MEMORIES: usize = 1;
pub const MAX_TABLES: usize = 1;
pub const MAX_TABLE_ELEMENTS: u32 = 10_000;
/// Fuel burned per `start_app` run; roughly ~100M simple operations.
pub const FUEL_PER_RUN: u64 = 100_000_000;

pub fn build_limits() -> StoreLimits {
    StoreLimitsBuilder::new()
        .memory_size(MAX_MEMORY_BYTES)
        .memories(MAX_MEMORIES)
        .tables(MAX_TABLES)
        .table_elements(MAX_TABLE_ELEMENTS)
        .build()
}

/// Create a store for one app run: limits enforced, fuel budget loaded.
pub fn new_store(engine: &wasmtime::Engine) -> Result<Store<StoreLimits>> {
    let mut store = Store::new(engine, build_limits());
    store.limiter(|limits| limits);
    store.set_fuel(FUEL_PER_RUN)?;
    Ok(store)
}
