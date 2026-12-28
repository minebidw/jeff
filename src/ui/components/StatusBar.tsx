export interface StatusBarProps {
  /** Whether the backend answered the most recent health poll. */
  backendOnline: boolean;
  /** Installed-app count to display. */
  appCount: number;
  /** Invoked when the Refresh button is clicked. */
  onRefresh(): void;
}

/**
 * Compose the status-bar summary line.
 *
 * @param backendOnline Whether the backend answered the last poll.
 * @param appCount Installed-app count to display.
 * @returns e.g. `"backend online · 2 app(s) installed"`.
 */
export function statusBarText(backendOnline: boolean, appCount: number): string {
  return `backend ${backendOnline ? "online" : "offline"} · ${appCount} app(s) installed`;
}

/**
 * Bottom status strip: backend health, installed-app count and a Refresh
 * action.
 *
 * Pure presentation: reads its data from props only; the refresh action is
 * delegated through `onRefresh`.
 */
export function StatusBar({ backendOnline, appCount, onRefresh }: StatusBarProps) {
  return (
    <footer className="status-bar">
      <p className={`backend-status ${backendOnline ? "online" : "offline"}`}>
        {statusBarText(backendOnline, appCount)}
      </p>
      <button className="refresh-btn" onClick={onRefresh}>
        Refresh
      </button>
    </footer>
  );
}
