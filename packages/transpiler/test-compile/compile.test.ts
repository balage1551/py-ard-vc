import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { lineFileFor, sketchPathFor, transpile } from "../src/index.js";
import { examplesPy, repoRoot } from "../test/examples.js";

/**
 * Transpiles every examples-py sketch, writes the .ino beside the source and compiles the
 * sketch folder with arduino-cli. Set ARDUINO_CLI to override the executable, FQBN the board.
 */
const cli = findArduinoCli();
const fqbn = process.env.FQBN ?? "arduino:avr:uno";
const buildRoot = mkdtempSync(path.join(tmpdir(), "py-ard-compile-"));

afterAll(() => rmSync(buildRoot, { recursive: true, force: true }));

describe.skipIf(!cli)(`arduino-cli compile (${fqbn})`, () => {
  for (const file of examplesPy()) {
    it(path.relative(repoRoot, file).replace(/\\/g, "/"), () => {
      const { code, diagnostics } = transpile(readFileSync(file, "utf8"), { fileName: file, lineFile: lineFileFor(file) });
      expect(diagnostics).toEqual([]);
      const ino = sketchPathFor(file);
      writeFileSync(ino, code!);

      const sketchDir = path.dirname(ino);
      const buildPath = path.join(buildRoot, path.basename(sketchDir));
      const result = spawnSync(cli!, ["compile", "--fqbn", fqbn, "--build-path", buildPath, "--warnings", "all", sketchDir], {
        encoding: "utf8",
      });
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status, output).toBe(0);
      // Warnings in our generated code are reported against the .py file via #line.
      const ownWarnings = output.split("\n").filter((l) => l.includes(path.basename(file)) && /warning:/.test(l));
      expect(ownWarnings).toEqual([]);
    });
  }
});

function findArduinoCli(): string | undefined {
  const candidates = [
    process.env.ARDUINO_CLI,
    "C:\\Program Files\\Arduino CLI\\arduino-cli.exe",
    "/usr/local/bin/arduino-cli",
    "/opt/homebrew/bin/arduino-cli",
  ].filter((c): c is string => !!c);
  const found = candidates.find((c) => existsSync(c));
  if (found) return found;
  const which = spawnSync(process.platform === "win32" ? "where" : "which", ["arduino-cli"], { encoding: "utf8" });
  return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : undefined;
}
