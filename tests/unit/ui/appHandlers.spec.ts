import { describe, expect, it } from "vitest";
import { createAppCardHandlers } from "../../../src/ui/appHandlers";
import { createStore, initialState, type Store } from "../../../src/ui/state";
import { createMockInvoke, type MockInvoke } from "../../mocks/tauri";

interface Harness {
  store: Store;
  mock: MockInvoke;
  handlers: ReturnType<typeof createAppCardHandlers>;
  refreshes: number;
  dismissed: string[];
}

function setup(
  invokeHandlers: Record<string, (args?: Record<string, unknown>) => unknown> = {},
): Harness {
  const store = createStore(initialState());
  const mock = createMockInvoke({
    start_app: () => "completed",
    stop_app: () => "stopped",
    uninstall_app: () => "uninstalled",
    ...invokeHandlers,
  });
  const harness: Harness = {
    store,
    mock,
    handlers: undefined as never,
    refreshes: 0,
    dismissed: [],
  };
  harness.handlers = createAppCardHandlers({
    store,
    refresh: async () => {
      harness.refreshes += 1;
    },
    onDismiss: (appId) => harness.dismissed.push(appId),
    invokeFn: mock.fn,
  });
  return harness;
}

describe("createAppCardHandlers", () => {
  it("onStart success: phase running, outcome logged, start_app invoked", async () => {
    const h = setup();
    await h.handlers.onStart("demo");
    expect(h.store.get().phases.demo).toEqual({ phase: "running" });
    expect(h.store.get().log).toEqual(["demo: completed"]);
    expect(h.mock.calls).toEqual([{ cmd: "start_app", args: { appId: "demo" } }]);
  });

  it("onStart failure: phase failed with error, failure logged", async () => {
    const h = setup({
      start_app: () => {
        throw new Error("boom");
      },
    });
    await h.handlers.onStart("demo");
    expect(h.store.get().phases.demo).toEqual({ phase: "failed", error: "Error: boom" });
    expect(h.store.get().log).toEqual(["demo failed to start: Error: boom"]);
  });

  it("onStop success: phase installed and stopped logged", async () => {
    const h = setup();
    await h.handlers.onStop("demo");
    expect(h.store.get().phases.demo).toEqual({ phase: "installed" });
    expect(h.store.get().log).toEqual(["demo stopped"]);
    expect(h.mock.calls).toEqual([{ cmd: "stop_app", args: { appId: "demo" } }]);
  });

  it("onStop failure: failure logged, phase untouched", async () => {
    const h = setup({
      stop_app: () => {
        throw new Error("not running");
      },
    });
    await h.handlers.onStop("demo");
    expect(h.store.get().phases.demo).toBeUndefined();
    expect(h.store.get().log).toEqual(["demo failed to stop: Error: not running"]);
  });

  it("onUninstall success: phase idle, selection dismissed, refreshed, logged", async () => {
    const h = setup();
    await h.handlers.onUninstall("demo");
    expect(h.store.get().phases.demo).toEqual({ phase: "idle" });
    expect(h.dismissed).toEqual(["demo"]);
    expect(h.refreshes).toBe(1);
    expect(h.store.get().log).toEqual(["demo uninstalled"]);
    expect(h.mock.calls).toEqual([{ cmd: "uninstall_app", args: { appId: "demo" } }]);
  });

  it("onUninstall failure: failure logged, no dismiss/refresh, phase untouched", async () => {
    const h = setup({
      uninstall_app: () => {
        throw new Error("disk full");
      },
    });
    await h.handlers.onUninstall("demo");
    expect(h.store.get().phases.demo).toBeUndefined();
    expect(h.dismissed).toEqual([]);
    expect(h.refreshes).toBe(0);
    expect(h.store.get().log).toEqual(["demo failed to uninstall: Error: disk full"]);
  });
});
