import { commands, defaultInvoke, type InvokeFn } from "../shared/ipc";

/**
 * Run-control wrappers around the Rust WASM container. Every call is delegated
 * to the `bridge` commands implemented in `src-tauri`; this module only exists
 * so the rest of the app speaks lifecycle language, not IPC language.
 */
export function startApp(appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> {
  return commands.startApp(appId, invokeFn);
}

export function stopApp(appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> {
  return commands.stopApp(appId, invokeFn);
}

export function uninstallApp(appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> {
  return commands.uninstallApp(appId, invokeFn);
}
