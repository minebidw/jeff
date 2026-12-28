import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { commands } from "../shared/ipc";
import { listInstalledApps } from "../lifecycle";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { createStore, initialState } from "./state";
import "./App.css";

/** Single app-wide store instance (also used by tests via `createStore`). */
const appStore = createStore(initialState());

function App() {
  const state = useSyncExternalStore(appStore.subscribe, appStore.get);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      await commands.ping();
      const apps = await listInstalledApps();
      appStore.set({ backendOnline: true, apps });
    } catch (error) {
      appStore.set({ backendOnline: false });
      appStore.appendLog(`backend unreachable: ${String(error)}`);
    }
  }, []);

  // Kick off the initial backend poll from an effect (never during render).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="app-shell">
      <div className="app-body">
        <Sidebar
          apps={state.apps}
          phases={state.phases}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />

        {/*
          Reserved main pane: cleared for the selected app's view, with only a
          placeholder when nothing is selected (default contents are on the
          roadmap, pending implementation). The previous sections live in
          `components/` (AppGrid, ActivityLog, DownloadSection) and the
          Start/Stop/Uninstall orchestration in `appHandlers.ts`, ready to be
          wired back in.
        */}
        <main className="container" data-selected={selectedId ?? undefined}>
          {selectedId === null && (
            <p className="container-placeholder">
              Nothing selected — the default contents are on the roadmap, pending
              implementation.
            </p>
          )}
        </main>
      </div>

      <StatusBar
        backendOnline={state.backendOnline}
        appCount={state.apps.length}
        onRefresh={() => void refresh()}
      />
    </div>
  );
}

export default App;

