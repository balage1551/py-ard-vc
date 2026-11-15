#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { formatDiagnostic } from "./diagnostics.js";
import { lineFileFor, sketchPathFor } from "./paths.js";
import { transpile } from "./transpile.js";

const USAGE = `usage: py-ard [--stdout | --check] [--no-line] <file.ard.py>...

Transpiles each file to an Arduino sketch: X/X.ard.py -> X/X.ino, foo.ard.py -> foo/foo.ino.
  --stdout   print the generated code instead of writing it
  --check    only report errors, write nothing
  --no-line  omit #line directives`;

function main(argv: string[]): number {
  const flags = new Set(argv.filter((a) => a.startsWith("-")));
  const files = argv.filter((a) => !a.startsWith("-"));
  if (files.length === 0 || flags.has("--help") || flags.has("-h")) {
    console.log(USAGE);
    return files.length === 0 && !flags.has("--help") && !flags.has("-h") ? 2 : 0;
  }

  let failed = false;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const { code, diagnostics } = transpile(source, {
      fileName: file,
      lineFile: lineFileFor(path.resolve(file)),
      lineDirectives: !flags.has("--no-line"),
    });
    for (const d of diagnostics) console.error(formatDiagnostic(file, d));
    if (code === undefined) {
      failed = true;
      continue;
    }
    if (flags.has("--stdout")) {
      process.stdout.write(code);
    } else if (!flags.has("--check")) {
      const out = sketchPathFor(file);
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, code);
      console.log(`${file} -> ${out}`);
    }
  }
  return failed ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
