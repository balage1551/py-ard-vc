import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { lineFileFor, sketchPathFor, transpile } from "../src/index.js";
import { examplesPy, repoRoot } from "./examples.js";

/**
 * Golden tests: every examples-py/<...>/X/X.ard.py must transpile to the committed X/X.ino.
 * After an intended output change, regenerate with `npm run test:update` and review the git diff.
 */
describe("golden: examples-py", () => {
  for (const file of examplesPy()) {
    it(path.relative(repoRoot, file).replace(/\\/g, "/"), async () => {
      const { code, diagnostics } = transpile(readFileSync(file, "utf8"), { fileName: file, lineFile: lineFileFor(file) });
      expect(diagnostics).toEqual([]);
      await expect(code).toMatchFileSnapshot(sketchPathFor(file));
    });
  }
});
