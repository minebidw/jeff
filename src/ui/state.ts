import type { AppPhase } from "../shared/types";
import type { InstalledApp } from "../shared/ipc";

export interface AppState {
  backendOnline: boolean;
  apps: InstalledApp[];
  phases: Record<string, AppPhase>;
  log: string[];
}

export const MAX_LOG_LINES = 200;

export function initialState(): AppState {
  return { backendOnline: false, apps: [], phases: {}, log: [] };
}

export type StateListener = (state: AppState) => void;

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  setPhase(appId: string, phase: AppPhase["phase"], error?: string): void;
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
