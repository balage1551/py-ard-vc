#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { formatDiagnostic } from "./diagnostics.js";
import { sketchPathFor } from "./paths.js";
import { parse } from "./parser/parse.js";

function main(argv: string[]): number {
  const files = argv.filter((a) => !a.startsWith("-"));
  if (files.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    console.log("usage: py-ard <file.py>...\n\nParses each file and reports syntax errors (emitter not implemented yet).");
    return files.length === 0 ? 2 : 0;
  }

  let failed = false;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const { tree, diagnostics } = parse(source);
    for (const d of diagnostics) {
      console.error(formatDiagnostic(file, d));
    }
    if (diagnostics.some((d) => d.severity === "error")) {
      failed = true;
    } else {
      console.log(`${file}: OK, ${tree.stmt().length} top-level statements -> ${sketchPathFor(file)} (emitter: TODO)`);
    }
  }
  return failed ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
