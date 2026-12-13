import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { findArduinoCli } from "../src/arduino.js";
import { scanLibraryFolders } from "../src/libraries.js";
import { expandPath, globalCliArgs, isBareCommand, libraryArgs } from "../src/settings.js";

describe("expandPath", () => {
  const vars = { workspaceFolder: path.resolve("/ws"), userHome: path.resolve("/home/u"), env: { TOOLS: path.resolve("/tools") } };

  it("expands variables", () => {
    expect(expandPath("${userHome}/cli", vars)).toBe(path.resolve("/home/u") + "/cli");
    expect(expandPath("~/cli", vars)).toBe(path.resolve("/home/u") + "/cli");
    expect(expandPath("${env:TOOLS}/arduino-cli", vars)).toBe(path.resolve("/tools") + "/arduino-cli");
    expect(expandPath("${workspaceFolder}/libs", vars)).toBe(path.resolve("/ws") + "/libs");
  });

  it("resolves relative paths against the workspace folder", () => {
    expect(expandPath("libs", vars)).toBe(path.join(path.resolve("/ws"), "libs"));
    expect(expandPath("libs", { userHome: "/h" })).toBe("libs");
  });

  it("keeps absolute paths and empty values", () => {
    expect(expandPath("C:\\x\\arduino-cli.exe", vars)).toBe("C:\\x\\arduino-cli.exe");
    expect(expandPath("  ", vars)).toBe("");
  });

  it("leaves ${workspaceFolder} alone without a workspace", () => {
    expect(expandPath("${workspaceFolder}/libs", { userHome: "/h" })).toBe("${workspaceFolder}/libs");
  });
});

describe("cli argument helpers", () => {
  it("builds global and library arguments", () => {
    expect(globalCliArgs("")).toEqual([]);
    expect(globalCliArgs("C:\\a b\\cli.yaml")).toEqual(["--config-file", "C:\\a b\\cli.yaml"]);
    expect(libraryArgs(["a", "b"])).toEqual(["--libraries", "a", "--libraries", "b"]);
    expect(isBareCommand("arduino-cli")).toBe(true);
    expect(isBareCommand("./arduino-cli")).toBe(false);
  });
});

describe("findArduinoCli with custom settings", () => {
  it("adds .exe to a path on Windows", () => {
    expect(findArduinoCli("D:\\tools\\arduino-cli", {}, (p) => p === "D:\\tools\\arduino-cli.exe", "win32")).toBe("D:\\tools\\arduino-cli.exe");
  });

  it("searches PATH for a custom command name, without the default locations", () => {
    expect(findArduinoCli("arduino-cli-1.2", { PATH: "/a:/b" }, (p) => p === "/b/arduino-cli-1.2", "linux")).toBe("/b/arduino-cli-1.2");
    expect(findArduinoCli("arduino-cli-1.2", { PATH: "/a" }, (p) => p === "/usr/bin/arduino-cli", "linux")).toBeUndefined();
  });
});

describe("scanLibraryFolders", () => {
  it("finds libraries and their headers, skipping missing folders", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "pyard-libs-"));
    try {
      fs.mkdirSync(path.join(root, "Foo", "src"), { recursive: true });
      fs.writeFileSync(path.join(root, "Foo", "src", "Foo.h"), "");
      fs.writeFileSync(path.join(root, "Foo", "library.properties"), "name=Foo\nversion=1.2.3\n");
      fs.mkdirSync(path.join(root, "Bar"));
      fs.writeFileSync(path.join(root, "Bar", "Bar.h"), "");
      fs.mkdirSync(path.join(root, "Empty"));
      const libs = scanLibraryFolders([root, path.join(root, "missing")]).sort((a, b) => a.name.localeCompare(b.name));
      expect(libs.map((l) => [l.name, l.version, l.location, l.providesIncludes])).toEqual([
        ["Bar", "", "extra", ["Bar.h"]],
        ["Foo", "1.2.3", "extra", ["Foo.h"]],
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
