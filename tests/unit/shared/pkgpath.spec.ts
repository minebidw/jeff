import { describe, expect, it } from "vitest";
import { isValidPackageName, MAX_PACKAGE_NAME_BYTES, resolvePackagePath } from "../../../src/shared/pkgpath";

describe("isValidPackageName", () => {
  it("accepts dot-separated lowercase alphanumeric names", () => {
    for (const name of ["a", "app", "app.com.jeff", "a1.b2.c3"]) {
      expect(isValidPackageName(name), name).toBe(true);
    }
  });

  it("rejects empty, oversized, and malformed names", () => {
    expect(isValidPackageName("")).toBe(false);
    expect(isValidPackageName("a.".repeat(20))).toBe(false); // > 64 bytes
    const long = "a".repeat(MAX_PACKAGE_NAME_BYTES + 1);
    expect(isValidPackageName(long)).toBe(false);
    expect(isValidPackageName("App.com")).toBe(false); // uppercase
    expect(isValidPackageName("app_com")).toBe(false); // underscore
    expect(isValidPackageName(".app")).toBe(false); // leading dot
    expect(isValidPackageName("app.")).toBe(false); // trailing dot
    expect(isValidPackageName("app..com")).toBe(false); // empty segment
    expect(isValidPackageName("app.cöm")).toBe(false); // non-ASCII
  });

  it("accepts a name of exactly the byte cap", () => {
    const cap = "a1.".repeat(21) + "a"; // 64 bytes: 21*3 + 1
    expect(cap.length).toBe(MAX_PACKAGE_NAME_BYTES);
    expect(isValidPackageName(cap)).toBe(true);
  });
});

describe("resolvePackagePath", () => {
  it("resolves absolute paths against the package root", () => {
    expect(resolvePackagePath("/wasm/app.wasm")).toBe("/wasm/app.wasm");
    expect(resolvePackagePath("/")).toBe("/");
    expect(resolvePackagePath("//usr///nested//file.txt")).toBe("/usr/nested/file.txt");
  });

  it("resolves relative paths against the current working folder", () => {
    expect(resolvePackagePath("app.wasm", "/wasm")).toBe("/wasm/app.wasm");
    expect(resolvePackagePath("nested/data.bin", "/assets")).toBe("/assets/nested/data.bin");
    expect(resolvePackagePath("file.txt")).toBe("/file.txt"); // default cwd is root
  });

  it("parses . and .. segments", () => {
    expect(resolvePackagePath("/wasm/./nested/../app.wasm")).toBe("/wasm/app.wasm");
    expect(resolvePackagePath("../sibling.txt", "/assets/textures")).toBe("/assets/sibling.txt");
    expect(resolvePackagePath("..", "/assets/textures")).toBe("/assets");
    expect(resolvePackagePath(".", "/usr")).toBe("/usr");
  });

  it("stops upward traversal at the package root", () => {
    expect(resolvePackagePath("../escape", "/assets")).toBe("/escape");
    expect(resolvePackagePath("../../deep/escape", "/assets/sub")).toBe("/deep/escape");
    expect(resolvePackagePath("/assets/../../escape")).toBeNull(); // underflow escapes the root
  });

  it("resolves the package root itself", () => {
    expect(resolvePackagePath("..", "/assets")).toBe("/");
    expect(resolvePackagePath("../..", "/assets/sub")).toBe("/");
  });

  it("rejects unsafe segments", () => {
    expect(resolvePackagePath("/assets/a<b.png")).toBeNull();
    expect(resolvePackagePath("/assets/a\\b.png")).toBeNull();
    expect(resolvePackagePath("/assets/con")).toBeNull(); // Windows-reserved stem
  });

  it("treats traversal parsing as exact: encoded dots are literal segments", () => {
    expect(resolvePackagePath("/assets/..%2Fescape")).toBe("/assets/..%2Fescape");
  });

  it("mirrors canonical form: parsing a resolved path is a fixed point", () => {
    const samples = ["/wasm/app.wasm", "/assets/textures/rock.png", "/usr/save.dat"];
    for (const path of samples) {
      expect(resolvePackagePath(path)).toBe(path);
      expect(resolvePackagePath(path.replace(/\//g, "//"))).toBe(path);
    }
  });
});
