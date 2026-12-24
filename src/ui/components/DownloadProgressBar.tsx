import type { PackageDownloadSnapshot } from "../../shared/downloads";

export interface DownloadProgressBarProps {
  /** Disk-reconciled staged-download progress for one app. */
  snapshot: PackageDownloadSnapshot;
}

/**
 * Progress bar for one crash-resumable package download.
 *
 * Pure presentation: renders the authoritative persisted/total bytes reported
 * by Rust's reconciliation.
 */
export function DownloadProgressBar({ snapshot }: DownloadProgressBarProps) {
  const percent =
    snapshot.totalBytes === 0
      ? 100
      : Math.min(100, Math.round((snapshot.persistedBytes / snapshot.totalBytes) * 100));
  return (
    <div className="download-progress" data-app={snapshot.appId}>
      <div className="download-progress-label">
        <span>
          {snapshot.appId} · {snapshot.completedFileCount}/{snapshot.fileCount} files
        </span>
        <span>
          {percent}% ({snapshot.persistedBytes}/{snapshot.totalBytes} bytes)
        </span>
      </div>
      <progress
        className="download-progress-bar"
        value={snapshot.persistedBytes}
        max={snapshot.totalBytes === 0 ? 1 : snapshot.totalBytes}
      />
    </div>
  );
}
