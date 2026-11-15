import { readdirSync, statSync } from "node:fs";
import * as path from "node:path";
import { isSourceFile } from "../src/paths.js";

export const repoRoot = path.resolve(import.meta.dirname, "../../..");

/** All .ard.py sources under examples-py/, sorted. */
export function examplesPy(): string[] {
  return walk(path.join(repoRoot, "examples-py"))
    .filter(isSourceFile)
    .sort();
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
