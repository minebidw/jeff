export interface ActivityLogProps {
  /** Log lines, oldest first (the store's `log`). */
  entries: string[];
}

/**
 * Activity log section rendering the store's log lines verbatim.
 *
 * Pure presentation extracted from `App.tsx`; kept out of the shell until the
 * store home / per-app views land on the roadmap.
 */
export function ActivityLog({ entries }: ActivityLogProps) {
  return (
    <section className="log">
      <h2>Activity</h2>
      <pre>{entries.join("\n")}</pre>
    </section>
  );
}
