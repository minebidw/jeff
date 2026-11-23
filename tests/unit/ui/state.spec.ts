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
