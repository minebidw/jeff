import type { PackageDownloadSnapshot } from "../../shared/downloads";
import { DownloadProgressBar } from "./DownloadProgressBar";

export interface DownloadSectionProps {
  /** Live staged-download progress keyed by app id (the store's `downloads`). */
  downloads: Record<string, PackageDownloadSnapshot>;
}

/**
 * Staged-download progress section, one bar per active download.
 *
 * Pure presentation extracted from `App.tsx`; kept out of the shell until the
 * install flow gains a surface in the UI.
 */
export function DownloadSection({ downloads }: DownloadSectionProps) {
  return (
    <section className="downloads">
      {Object.values(downloads).map((snapshot) => (
        <DownloadProgressBar key={snapshot.appId} snapshot={snapshot} />
      ))}
    </section>
  );
}
