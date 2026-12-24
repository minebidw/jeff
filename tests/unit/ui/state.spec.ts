import { describe, expect, it } from "vitest";
import { createStore, initialState, MAX_LOG_LINES } from "../../../src/ui/state";

describe("store", () => {
  it("merges patches", () => {
    const store = createStore(initialState());
    store.set({ backendOnline: true });
    store.set({ apps: [{ id: "demo", sizeBytes: 1 }] });
    expect(store.get().backendOnline).toBe(true);
    expect(store.get().apps).toEqual([{ id: "demo", sizeBytes: 1 }]);
  });

  it("records download progress per app without touching other entries", () => {
    const store = createStore(initialState());
    expect(store.get().downloads).toEqual({});

    store.setDownload({
      appId: "demo",
      packageCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
      inventory: {
        rootCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
        entries: [],
        totalBytes: 0,
        fileCount: 0,
        directoryCount: 0,
      },
      totalBytes: 100,
      persistedBytes: 25,
      fileCount: 2,
      completedFileCount: 0,
      files: [],
    });

    expect(store.get().downloads.demo?.persistedBytes).toBe(25);

    store.setDownload({
      appId: "other",
      packageCid: "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti",
      inventory: {
        rootCid: "bafkreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti",
        entries: [],
        totalBytes: 0,
        fileCount: 0,
        directoryCount: 0,
      },
      totalBytes: 5,
      persistedBytes: 5,
      fileCount: 1,
      completedFileCount: 1,
      files: [],
    });

    expect(store.get().downloads.demo?.persistedBytes).toBe(25);
    expect(store.get().downloads.other?.completedFileCount).toBe(1);
  });

  it("notifies subscribers and stops after unsubscribe", () => {
    const store = createStore(initialState());
    const seen: number[] = [];
    const unsubscribe = store.subscribe(() => seen.push(store.get().log.length));
    store.appendLog("one");
    unsubscribe();
    store.appendLog("two");
    expect(seen).toEqual([1]);
  });

  it("records phases per app", () => {
    const store = createStore(initialState());
    store.setPhase("demo", "failed", "boom");
    expect(store.get().phases.demo).toEqual({ phase: "failed", error: "boom" });
  });

  it("caps the log length", () => {
    const store = createStore(initialState());
    for (let i = 0; i < MAX_LOG_LINES + 10; i++) store.appendLog(`line ${i}`);
    expect(store.get().log.length).toBe(MAX_LOG_LINES);
    expect(store.get().log[store.get().log.length - 1]).toBe(`line ${MAX_LOG_LINES + 9}`);
  });
});
