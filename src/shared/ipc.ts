/**
 * Single source of truth for the TypeScript <-> Rust command surface.
 *
 * Rust implements these commands in `src-tauri/src/bridge/commands.rs`; the
 * names and payload shapes declared here must stay in sync with it. The real
 * `invoke` from `@tauri-apps/api` is loaded lazily so this module (and
 * everything built on top of it) stays testable outside a running webview.
 */
export type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export const defaultInvoke: InvokeFn = async (cmd, args) => {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
};

export interface InstalledApp {
  id: string;
  sizeBytes: number;
  name?: string;
  version?: string;
}

function asString(value: unknown): string {
  if (typeof value !== "string") throw new Error(`expected string from Rust, got ${typeof value}`);
  return value;
}

function asInstalledApp(value: unknown): InstalledApp {
  if (typeof value !== "object" || value === null) throw new Error("expected object from Rust");
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.sizeBytes !== "number") {
    throw new Error("malformed InstalledApp payload from Rust");
  }
  return { id: v.id, sizeBytes: v.sizeBytes };
}

function asInstalledApps(value: unknown): InstalledApp[] {
  if (!Array.isArray(value)) throw new Error("expected array from Rust");
  return value.map(asInstalledApp);
}

export const commands = {
  ping: (invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("ping").then(asString),

  installApp: (appId: string, wasmBase64: string, invokeFn: InvokeFn = defaultInvoke): Promise<InstalledApp> =>
    invokeFn("install_app", { appId, wasmBase64 }).then(asInstalledApp),

  listApps: (invokeFn: InvokeFn = defaultInvoke): Promise<InstalledApp[]> =>
    invokeFn("list_apps").then(asInstalledApps),

  startApp: (appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("start_app", { appId }).then(asString),

  stopApp: (appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("stop_app", { appId }).then(asString),

  uninstallApp: (appId: string, invokeFn: InvokeFn = defaultInvoke): Promise<string> =>
    invokeFn("uninstall_app", { appId }).then(asString),
};
