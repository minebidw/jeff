import { commands, defaultInvoke, type InvokeFn } from "../shared/ipc";

/**
 * Run-control wrappers around the Rust WASM container. Every call is delegated
 * to the `bridge` commands implemented in `src-tauri`; this module only exists
 * so the rest of the app speaks lifecycle language, not IPC language.
 */
/**
 * Compile and run an installed app in a fresh sandboxed container.
 *
 * @param appId Installed app id.
 * @param entry Optional app-folder-relative module path (`wasm/...`) for
 *   folder installs; omitted uses the recorded default entry point (folder
 *   installs) or the legacy single-module file.
 * @param invokeFn IPC override for tests.
 * @returns A human-readable run outcome (see `commands.startApp`).
 * @throws {Error} Under the conditions of `commands.startApp` (unknown id,
 *   invalid entry, missing `_start`, trap, fuel exhaustion).
 */
export function startApp(
  appId: string,
  entry?: string,
  invokeFn: InvokeFn = defaultInvoke,
): Promise<string> {
  return commands.startApp(appId, entry, invokeFn);
}

export function stopApp(appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> {
  return commands.stopApp(appId, invokeFn);
}

export function uninstallApp(appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> {
  return commands.uninstallApp(appId, invokeFn);
}
