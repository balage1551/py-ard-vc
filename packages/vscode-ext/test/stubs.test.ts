import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { hasCoreStubs, writeCoreStubs } from "../src/stubFiles.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const shippedDir = path.join(repoRoot, "packages/vscode-ext/stubs");
const shipped = (f: string) => readFileSync(path.join(shippedDir, f), "utf8");

/** The repo keeps copies so Pylance works when either folder is opened; they must match the shipped stubs. */
describe("stub copies in the repo", () => {
  for (const root of ["", "examples-py/"]) {
    for (const f of ["__builtins__.pyi", "Arduino.pyi"]) {
      it(`${root}typings/${f} matches the shipped one`, () => {
        expect(readFileSync(path.join(repoRoot, root, "typings", f), "utf8"), "run 'py-ard: Add / Update Pylance Stubs'").toBe(shipped(f));
      });
    }
  }
});

describe("writeCoreStubs", () => {
  const tmp = () => mkdtempSync(path.join(tmpdir(), "py-ard-stubs-"));

  it("writes both core stubs into the stubs folder, which may be outside the project", () => {
    const project = tmp();
    const shared = path.join(tmp(), "shared stubs");
    expect(hasCoreStubs(shared)).toBe(false);
    writeCoreStubs(shippedDir, shared, project);
    expect(readFileSync(path.join(shared, "__builtins__.pyi"), "utf8")).toBe(shipped("__builtins__.pyi"));
    expect(readFileSync(path.join(shared, "Arduino.pyi"), "utf8")).toBe(shipped("Arduino.pyi"));
    expect(hasCoreStubs(shared)).toBe(true);
    expect(existsSync(path.join(project, "__builtins__.pyi"))).toBe(false);
  });

  it("removes the unchanged __builtins__.pyi that older versions left in the project root", () => {
    const project = tmp();
    writeFileSync(path.join(project, "__builtins__.pyi"), shipped("__builtins__.pyi"));
    mkdirSync(path.join(project, "typings"));
    writeFileSync(path.join(project, "typings", "Arduino.pyi"), shipped("Arduino.pyi"));
    expect(hasCoreStubs(path.join(project, "typings"))).toBe(false); // old layout: offered again
    writeCoreStubs(shippedDir, path.join(project, "typings"), project);
    expect(existsSync(path.join(project, "__builtins__.pyi"))).toBe(false);
    expect(hasCoreStubs(path.join(project, "typings"))).toBe(true);
  });

  it("keeps a __builtins__.pyi in the project root that was edited", () => {
    const project = tmp();
    writeFileSync(path.join(project, "__builtins__.pyi"), "from Arduino import *\nMY_PIN: int\n");
    writeCoreStubs(shippedDir, path.join(project, "typings"), project);
    expect(existsSync(path.join(project, "__builtins__.pyi"))).toBe(true);
  });
});
