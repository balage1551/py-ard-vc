import * as path from "node:path";
import { buildModule } from "./astBuilder.js";
import type { Diagnostic } from "./diagnostics.js";
import { emitModule } from "./emit.js";
import { parse } from "./parser/parse.js";

export interface TranspileOptions {
  /**
   * Path of the Python file. Only its name is used: for the header comment and, unless
   * `lineFile` is given, for `#line` directives (the .ino sits next to the source in the
   * examples-py layout, so the bare name resolves relative to the sketch folder).
   */
  fileName?: string;
  /** Overrides the file name written into `#line` directives (e.g. "../blink.ard.py"). */
  lineFile?: string;
  /** Python module → C++ header for libraries whose header is not `<Module>.h`. */
  headerOverrides?: Record<string, string>;
  /** Emit `#line` directives (default true). */
  lineDirectives?: boolean;
  /** Baud rate of the Serial.begin() added when print() is used without one (default 9600, 0 = never add). */
  serialBaud?: number;
  /** Carry `#` comments into the C++ as `//` comments (default true). */
  comments?: boolean;
}

export interface TranspileResult {
  /** The generated sketch, or undefined if there were errors. */
  code?: string;
  diagnostics: Diagnostic[];
}

/** Python subset source → Arduino C++ (.ino) source. Never throws on bad input. */
export function transpile(source: string, options: TranspileOptions = {}): TranspileResult {
  const { tree, diagnostics, comments, codeLines } = parse(source);
  if (diagnostics.some((d) => d.severity === "error")) return { diagnostics };

  const module = buildModule(tree, diagnostics);
  if (diagnostics.some((d) => d.severity === "error")) return { diagnostics };

  const name = path.basename(options.fileName ?? "sketch.ard.py");
  const code = emitModule(
    module,
    {
      sourceName: name,
      lineFile: options.lineFile ?? name,
      headerOverrides: options.headerOverrides,
      lineDirectives: options.lineDirectives,
      serialBaud: options.serialBaud,
      comments: options.comments === false ? [] : comments,
      codeLines,
    },
    diagnostics,
  );
  diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
  return { code, diagnostics };
}
