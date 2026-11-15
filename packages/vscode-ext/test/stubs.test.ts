import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const shipped = (f: string) => readFileSync(path.join(repoRoot, "packages/vscode-ext/stubs", f), "utf8");

/** The repo keeps copies so Pylance works when either folder is opened; they must match the shipped stubs. */
describe("stub copies in the repo", () => {
  for (const root of ["", "examples-py/"]) {
    it(`${root}__builtins__.pyi matches the shipped one`, () => {
      expect(readFileSync(path.join(repoRoot, root, "__builtins__.pyi"), "utf8"), "run 'py-ard: Add / Update Pylance Stubs'").toBe(shipped("__builtins__.pyi"));
    });
    it(`${root}typings/Arduino.pyi matches the shipped one`, () => {
      expect(readFileSync(path.join(repoRoot, root, "typings/Arduino.pyi"), "utf8"), "run 'py-ard: Add / Update Pylance Stubs'").toBe(shipped("Arduino.pyi"));
    });
  }
});
