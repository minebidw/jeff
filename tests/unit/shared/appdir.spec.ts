import { describe, expect, it } from "vitest";
import {
  APP_SUBFOLDERS,
  MAX_ENTRY_LENGTH,
  MAX_ENTRY_SEGMENTS,
  MAX_SEGMENT_LENGTH,
  isAppSubfolder,
  isSafePackageEntryPath,
  isSafeSegment,
  splitPackageEntry,
} from "../../../src/shared/appdir";

describe("isSafeSegment", () => {
  it("accepts ordinary file and directory names", () => {
    for (const segment of ["app.wasm", ".hidden", "rock.png", "a".repeat(MAX_SEGMENT_LENGTH)]) {
      expect(isSafeSegment(segment), segment).toBe(true);
    }
  });

  it("rejects dot segments, separators, and reserved Windows stems", () => {
    for (const segment of [".", "..", "", "con", "CON.txt", "com1.dat", "lpt9.prn"]) {
      expect(isSafeSegment(segment), segment).toBe(false);
    }
  });

  it("rejects special characters, controls, and trailing dot/space", () => {
    for (const segment of [
      'a"b',
      "a<b",
      "a>b",
      "a:b",
      "a|b",
      "a?b",
      "a*b",
      "a\u0000b",
      "a\u007fb",
      "trailing.",
      "trailing ",
    ]) {
      expect(isSafeSegment(segment), JSON.stringify(segment)).toBe(false);
    }
  });

  it("rejects over-long segments", () => {
    expect(isSafeSegment("a".repeat(MAX_SEGMENT_LENGTH + 1))).toBe(false);
  });
});

describe("isSafePackageEntryPath", () => {
  it("accepts nested safe paths", () => {
    for (const path of ["app.wasm", "wasm/app.wasm", "assets/textures/rock.png", ".config/app.cfg"]) {
      expect(isSafePackageEntryPath(path), path).toBe(true);
    }
  });

  it("rejects traversal and separator tricks", () => {
    for (const path of ["", "/", "/app.wasm", "app.wasm/", "..", "../escape", "wasm/../escape", "wasm/./x", "wasm//x", "wasm\\x", "C:/wasm/x"]) {
      expect(isSafePackageEntryPath(path), path).toBe(false);
    }
  });

  it("enforces the length and depth caps", () => {
    expect(isSafePackageEntryPath(`a/${"b".repeat(MAX_ENTRY_LENGTH)}`)).toBe(false);
    const deep = Array.from({ length: MAX_ENTRY_SEGMENTS + 1 }, (_, i) => `s${i}`).join("/");
    expect(isSafePackageEntryPath(deep)).toBe(false);
    const atCap = Array.from({ length: MAX_ENTRY_SEGMENTS }, (_, i) => `s${i}`).join("/");
    expect(isSafePackageEntryPath(atCap)).toBe(true);
  });
});

describe("APP_SUBFOLDERS and helpers", () => {
  it("declares exactly the four mandatory subfolders", () => {
    expect(APP_SUBFOLDERS).toEqual(["wasm", "shaders", "assets", "usr"]);
  });

  it("recognizes subfolder names case-sensitively", () => {
    expect(isAppSubfolder("wasm")).toBe(true);
    expect(isAppSubfolder("WASM")).toBe(false);
    expect(isAppSubfolder("bin")).toBe(false);
  });

  it("routes entries to their subfolder", () => {
    expect(splitPackageEntry("wasm/app.wasm")).toEqual({ root: "wasm", rest: "app.wasm" });
    expect(splitPackageEntry("usr")).toEqual({ root: "usr", rest: "" });
    expect(splitPackageEntry("shaders/basic.frag")).toEqual({ root: "shaders", rest: "basic.frag" });
    expect(splitPackageEntry("README.md")).toEqual({ root: null, rest: "README.md" });
    expect(splitPackageEntry("../escape")).toBeNull();
  });
});
