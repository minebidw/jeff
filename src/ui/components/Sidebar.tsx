import type { InstalledApp } from "../../shared/ipc";
import type { AppPhase } from "../../shared/types";

export interface SidebarProps {
  /** Installed apps, in the order returned by the backend (sorted by id). */
  apps: InstalledApp[];
  /** Latest lifecycle phase per app id; missing entries display as `idle`. */
  phases: Record<string, AppPhase>;
  /** Currently highlighted app id, or `null` when nothing is selected. */
  selectedId: string | null;
  /** Invoked with the app id when an entry is clicked. */
  onSelect(appId: string): void;
}

/**
 * Left navigation sidebar listing every installed app.
 *
 * Pure presentation: reads its data from props only and reports selection
 * through `onSelect`.
 */
export function Sidebar({ apps, phases, selectedId, onSelect }: SidebarProps) {
  return (
    <aside className="sidebar">
      <h2 className="sidebar-title">Installed apps ({apps.length})</h2>
      <nav className="sidebar-list">
        {apps.length === 0 ? (
          <p className="sidebar-empty">No apps installed yet.</p>
        ) : (
          apps.map((app) => {
            const phase = phases[app.id]?.phase ?? "idle";
            return (
              <button
                key={app.id}
                type="button"
                className={`sidebar-item${app.id === selectedId ? " selected" : ""}`}
                onClick={() => onSelect(app.id)}
              >
                <span className="sidebar-item-name">{app.name ?? app.id}</span>
                <span className="sidebar-item-meta">
                  {app.version !== undefined && (
                    <span className="sidebar-item-version">{app.version}</span>
                  )}
                  <span className="sidebar-phase" data-phase={phase}>
                    {phase}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </nav>
    </aside>
  );
}
