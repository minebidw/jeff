import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import type { PackageDownloadSnapshot } from "../../../src/shared/downloads";
import { DownloadProgressBar } from "../../../src/ui/components/DownloadProgressBar";
import { DownloadSection } from "../../../src/ui/components/DownloadSection";

function snapshot(appId: string, persistedBytes: number): PackageDownloadSnapshot {
  return {
    appId,
    packageCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
    inventory: {
      rootCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
      entries: [],
      totalBytes: 0,
      fileCount: 0,
      directoryCount: 0,
    },
    totalBytes: 100,
    persistedBytes,
    fileCount: 2,
    completedFileCount: 0,
    files: [],
  };
}

describe("DownloadSection", () => {
  it("renders one progress bar per download snapshot", () => {
    const a = snapshot("alpha", 10);
    const b = snapshot("beta", 90);
    const el = DownloadSection({ downloads: { alpha: a, beta: b } });
    expect(el.type).toBe("section");
    expect(el.props.className).toBe("downloads");

    const bars = el.props.children as ReactElement<any>[];
    expect(bars).toHaveLength(2);
    expect(bars[0].type).toBe(DownloadProgressBar);
    expect(bars[0].props.snapshot).toBe(a);
    expect(bars[1].props.snapshot).toBe(b);
  });

  it("renders an empty section when nothing is downloading", () => {
    const el = DownloadSection({ downloads: {} });
    expect(el.type).toBe("section");
    expect(el.props.className).toBe("downloads");
    expect(el.props.children).toEqual([]);
  });
});
