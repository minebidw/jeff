//! TypeScript boundary: Tauri commands (TypeScript -> Rust calls) and events
//! (Rust -> TypeScript pushes). This is the only place the two worlds meet.

pub mod commands;
pub mod events;
