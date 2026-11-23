import type { InstalledApp } from "../../shared/ipc";

export interface AppCardHandlers {
  onStart(appId: string): void;
  onStop(appId: string): void;
  onUninstall(appId: string): void;
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value % 1 === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

export function AppCard({ app, handlers }: { app: InstalledApp; handlers: AppCardHandlers }) {
  return (
    <article className="app-card">
      <h3>{app.name ?? app.id}</h3>
      <p className="app-meta">
        {[app.version, formatSize(app.sizeBytes)].filter(Boolean).join(" · ")}
      </p>
      <div className="app-actions">
        <button onClick={() => handlers.onStart(app.id)}>Start</button>
        <button onClick={() => handlers.onStop(app.id)}>Stop</button>
        <button className="danger" onClick={() => handlers.onUninstall(app.id)}>
          Uninstall
        </button>
      </div>
    </article>
  );
}
