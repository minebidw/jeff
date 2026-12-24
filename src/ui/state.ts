import type { AppPhase } from "../shared/types";
import type { InstalledApp } from "../shared/ipc";
import type { PackageDownloadSnapshot } from "../shared/downloads";

export interface AppState {
  backendOnline: boolean;
  apps: InstalledApp[];
  phases: Record<string, AppPhase>;
  /** Live staged-download progress keyed by app id. */
  downloads: Record<string, PackageDownloadSnapshot>;
  log: string[];
}

export const MAX_LOG_LINES = 200;

export function initialState(): AppState {
  return { backendOnline: false, apps: [], phases: {}, downloads: {}, log: [] };
}

export type StateListener = (state: AppState) => void;

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  setPhase(appId: string, phase: AppPhase["phase"], error?: string): void;
  setDownload(snapshot: PackageDownloadSnapshot): void;
  appendLog(line: string): void;
  subscribe(listener: StateListener): () => void;
}

/** Framework-observable store: React binds it via `useSyncExternalStore`. */
export function createStore(state: AppState = initialState()): Store {
  let current = state;
  const listeners = new Set<StateListener>();
  const commit = (next: AppState): void => {
    current = next;
    for (const listener of listeners) listener(current);
  };
  return {
    get: () => current,
    set: (patch) => commit({ ...current, ...patch }),
    setPhase: (appId, phase, error) =>
      commit({ ...current, phases: { ...current.phases, [appId]: { phase, error } } }),
    setDownload: (snapshot) =>
      commit({
        ...current,
        downloads: { ...current.downloads, [snapshot.appId]: snapshot },
      }),
    appendLog: (line) =>
      commit({ ...current, log: [...current.log, line].slice(-MAX_LOG_LINES) }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
