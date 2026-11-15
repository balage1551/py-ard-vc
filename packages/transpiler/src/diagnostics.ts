export type Severity = "error" | "warning" | "info";

/** A problem in the Python source. `line` is 1-based, `column` 0-based (ANTLR convention). */
export interface Diagnostic {
  severity: Severity;
  line: number;
  column: number;
  /** Length of the offending text in characters (at least 1). */
  length: number;
  message: string;
  /** Which stage produced it. */
  source: "syntax" | "semantic";
}

/** gcc-style rendering, `file:line:col: error: message` (column printed 1-based). */
export function formatDiagnostic(file: string, d: Diagnostic): string {
  return `${file}:${d.line}:${d.column + 1}: ${d.severity}: ${d.message}`;
}
