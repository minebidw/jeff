import { useCallback, useMemo, useSyncExternalStore } from "react";
import { commands } from "../shared/ipc";
import { listInstalledApps } from "../lifecycle";
import { AppCard, type AppCardHandlers } from "./components/AppCard";
import { DownloadProgressBar } from "./components/DownloadProgressBar";
import { createStore, initialState, type AppState } from "./state";
import "./App.css";

/** Single app-wide store instance (also used by tests via `createStore`). */
const appStore = createStore(initialState());

function App() {
  const state = useSyncExternalStore(appStore.subscribe, appStore.get);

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

  useMemo(() => void refresh(), [refresh]);

  const handlers: AppCardHandlers = useMemo(
    () => ({
      onStart: async (id) => {
        try {
          appStore.setPhase(id, "running");
          const result = await commands.startApp(id);
          appStore.appendLog(`${id}: ${result}`);
        } catch (error) {
          appStore.setPhase(id, "failed", String(error));
          appStore.appendLog(`${id} failed to start: ${String(error)}`);
        }
      },
      onStop: async (id) => {
        try {
          await commands.stopApp(id);
          appStore.setPhase(id, "installed");
          appStore.appendLog(`${id} stopped`);
        } catch (error) {
          appStore.appendLog(`${id} failed to stop: ${String(error)}`);
        }
      },
      onUninstall: async (id) => {
        try {
          await commands.uninstallApp(id);
          appStore.setPhase(id, "idle");
          await refresh();
          appStore.appendLog(`${id} uninstalled`);
        } catch (error) {
          appStore.appendLog(`${id} failed to uninstall: ${String(error)}`);
        }
      },
    }),
    [refresh],
  );

  const renderState = (state: AppState) => (
    <main className="container">
      <h1>jeff — WASM app store</h1>
      <p className={`backend-status ${state.backendOnline ? "online" : "offline"}`}>
        backend {state.backendOnline ? "online" : "offline"} · {state.apps.length} app(s)
        installed
      </p>

      <section className="downloads">
        {Object.values(state.downloads).map((snapshot) => (
          <DownloadProgressBar key={snapshot.appId} snapshot={snapshot} />
        ))}
      </section>

      <section className="app-grid">
        {state.apps.map((app) => (
          <AppCard key={app.id} app={app} handlers={handlers} />
        ))}
      </section>

      <section className="log">
        <h2>Activity</h2>
        <pre>{state.log.join("\n")}</pre>
      </section>

      <button className="refresh-btn" onClick={() => void refresh()}>
        Refresh
      </button>
    </main>
  );

  return renderState(state);
}

export default App;
