import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const source = readFileSync(path.join(repoRoot, "packages/vscode-ext/stubs/__builtins__.pyi"), "utf8");

/** The repo keeps copies so Pylance works when either folder is opened; they must match the shipped stubs. */
describe("__builtins__.pyi copies", () => {
  for (const copy of ["__builtins__.pyi", "examples-py/__builtins__.pyi"]) {
    it(`${copy} matches packages/vscode-ext/stubs/__builtins__.pyi`, () => {
      expect(readFileSync(path.join(repoRoot, copy), "utf8"), "copy it again from packages/vscode-ext/stubs").toBe(source);
    });
  }
});
