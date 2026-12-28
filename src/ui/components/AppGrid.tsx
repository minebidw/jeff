import type { InstalledApp } from "../../shared/ipc";
import { AppCard, type AppCardHandlers } from "./AppCard";

export interface AppGridProps {
  /** Installed apps, in display order. */
  apps: InstalledApp[];
  /** Start/stop/uninstall handlers forwarded to every card. */
  handlers: AppCardHandlers;
}

/**
 * Grid of installed-app cards with lifecycle actions.
 *
 * Pure presentation extracted from `App.tsx` (whose main pane is now reserved
 * for per-app views); kept out of the shell until the store home lands on the
 * roadmap. Wire it up with `createAppCardHandlers` from `../appHandlers`.
 */
export function AppGrid({ apps, handlers }: AppGridProps) {
  return (
    <section className="app-grid">
      {apps.map((app) => (
        <AppCard key={app.id} app={app} handlers={handlers} />
      ))}
    </section>
  );
}
