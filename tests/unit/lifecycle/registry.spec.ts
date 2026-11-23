import { describe, expect, it } from "vitest";
import { mergeWithMeta } from "../../../src/lifecycle/registry";

describe("mergeWithMeta", () => {
  it("adds name/version from the meta index", () => {
    const apps = [{ id: "demo", sizeBytes: 10 }];
    expect(mergeWithMeta(apps, { demo: { name: "Demo", version: "1.0.0" } })).toEqual([
      { id: "demo", sizeBytes: 10, name: "Demo", version: "1.0.0" },
    ]);
  });

  it("leaves apps without meta untouched", () => {
    const apps = [{ id: "demo", sizeBytes: 10 }];
    expect(mergeWithMeta(apps, {})).toEqual(apps);
  });
});
