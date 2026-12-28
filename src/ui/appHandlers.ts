import { commands, type InvokeFn } from "../shared/ipc";
import type { AppCardHandlers } from "./components/AppCard";
import type { Store } from "./state";

export interface AppCardHandlerDeps {
  /** Store recording lifecycle phases and activity-log lines. */
  store: Store;
  /** Reload the installed-app list from the backend. */
  refresh(): Promise<void>;
  /** Called after a successful uninstall so the shell can drop the selection. */
  onDismiss?(appId: string): void;
  /** IPC transport override for tests; defaults to the real Tauri bridge. */
  invokeFn?: InvokeFn;
}

/**
 * Build the Start/Stop/Uninstall orchestration behind `AppCard` actions.
 *
 * Extracted from `App.tsx` (whose main pane is now reserved for per-app
 * views) so the orchestration stays unit-tested while the app grid is out of
 * the shell; hand the result to `AppGrid` when it returns.
 *
 * @param deps Store, refresh callback, optional selection-dismiss callback
 *   and optional IPC transport override.
 * @returns Handlers delegating to the `start_app`/`stop_app`/`uninstall_app`
 *   commands and recording phase + log transitions in `deps.store`.
 */
export function createAppCardHandlers(deps: AppCardHandlerDeps): AppCardHandlers {
  const { store, refresh, onDismiss, invokeFn } = deps;
  return {
    onStart: async (id) => {
      try {
        store.setPhase(id, "running");
        const result = await commands.startApp(id, undefined, invokeFn);
        store.appendLog(`${id}: ${result}`);
      } catch (error) {
        store.setPhase(id, "failed", String(error));
        store.appendLog(`${id} failed to start: ${String(error)}`);
      }
    },
    onStop: async (id) => {
      try {
        await commands.stopApp(id, invokeFn);
        store.setPhase(id, "installed");
        store.appendLog(`${id} stopped`);
      } catch (error) {
        store.appendLog(`${id} failed to stop: ${String(error)}`);
      }
    },
    onUninstall: async (id) => {
      try {
        await commands.uninstallApp(id, invokeFn);
        store.setPhase(id, "idle");
        onDismiss?.(id);
        await refresh();
        store.appendLog(`${id} uninstalled`);
      } catch (error) {
        store.appendLog(`${id} failed to uninstall: ${String(error)}`);
      }
    },
  };
}
