/**
 * arduino-cli helpers. Everything except `runCli` is pure (no vscode import) and unit-tested.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------- locating arduino-cli

const DEFAULT_LOCATIONS = [
  "C:\\Program Files\\Arduino CLI\\arduino-cli.exe",
  "/usr/local/bin/arduino-cli",
  "/opt/homebrew/bin/arduino-cli",
  "/usr/bin/arduino-cli",
];

/**
 * Resolves the arduino-cli executable. A path in the setting (already expanded) is used as it is; a
 * command name is searched on PATH, and for the default ("arduino-cli") also in the usual install
 * locations — VS Code may have been started before arduino-cli was installed, so its PATH can be stale.
 */
export function findArduinoCli(
  setting: string,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = fs.existsSync,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const configured = setting.trim() || "arduino-cli";
  const win = platform === "win32";
  const addExe = (p: string) => (win && !/\.exe$/i.test(p) ? `${p}.exe` : p);
  if (/[\\/]/.test(configured)) {
    // a path: as it is, or with ".exe" added on Windows
    return [configured, addExe(configured)].find((p) => exists(p));
  }
  // a command name: PATH, and for the default name also the usual install locations
  const exe = addExe(configured);
  const sep = platform === "win32" ? ";" : ":";
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  const dirs = (env.PATH ?? env.Path ?? "").split(sep).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir.replace(/^"|"$/g, ""), exe);
    if (exists(candidate)) return candidate;
  }
  return configured === "arduino-cli" ? DEFAULT_LOCATIONS.find((p) => exists(p)) : undefined;
}

/** A resolved arduino-cli: the executable and the global options every call gets (e.g. --config-file). */
export interface ArduinoCli {
  exe: string;
  globalArgs: string[];
}

// ---------------------------------------------------------------- running

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  onOutput?: (text: string) => void;
  signal?: AbortSignal;
  /** Extra environment variables (e.g. ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL). */
  env?: Record<string, string>;
}

/** Runs arduino-cli with an argument array (no shell, so paths with spaces are safe). */
export function runCli(cli: ArduinoCli, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cli.exe, [...cli.globalArgs, ...args], {
      cwd: options.cwd,
      signal: options.signal,
      windowsHide: true,
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      stdout += d;
      options.onOutput?.(d);
    });
    child.stderr.on("data", (d: string) => {
      stderr += d;
      options.onOutput?.(d);
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

// ---------------------------------------------------------------- boards and ports

export interface Board {
  name: string;
  fqbn: string;
}

export interface Port {
  address: string;
  label: string;
  protocolLabel: string;
  /** Boards arduino-cli recognised on this port (by USB VID/PID). */
  boards: Board[];
}

/** Parses `arduino-cli board list --format json`; ports with a recognised board come first. */
export function parseBoardList(json: string): Port[] {
  const data = JSON.parse(json) as { detected_ports?: unknown[] } | unknown[];
  const entries = Array.isArray(data) ? data : (data.detected_ports ?? []);
  const ports = entries.map((e) => {
    const entry = e as { port?: Record<string, unknown>; matching_boards?: { name?: string; fqbn?: string }[] };
    const port = entry.port ?? {};
    return {
      address: String(port.address ?? ""),
      label: String(port.label ?? port.address ?? ""),
      protocolLabel: String(port.protocol_label ?? ""),
      boards: (entry.matching_boards ?? [])
        .filter((b) => b.fqbn)
        .map((b) => ({ name: b.name ?? b.fqbn!, fqbn: b.fqbn! })),
    };
  });
  return ports.filter((p) => p.address).sort((a, b) => Number(b.boards.length > 0) - Number(a.boards.length > 0));
}

/** Parses `arduino-cli board listall --format json` (boards of installed cores), sorted by name. */
export function parseBoardListAll(json: string): Board[] {
  const data = JSON.parse(json) as { boards?: { name?: string; fqbn?: string }[] };
  return (data.boards ?? [])
    .filter((b) => b.fqbn && b.name)
    .map((b) => ({ name: b.name!, fqbn: b.fqbn! }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- compiler output

export interface CompilerMessage {
  /** File as gcc printed it: our relative #line path, or an absolute path. */
  file: string;
  line: number;
  /** 1-based; refers to the generated C++ text, not the Python source. */
  column: number;
  severity: "error" | "warning" | "note";
  message: string;
}

// `C:\path\x.ino:3:10: fatal error: ...` / `X.ard.py:9:3: error: ...` — the lazy path match copes with drive letters.
const GCC_LINE = /^(.+?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;

/** Extracts gcc diagnostics from arduino-cli compile output (ANSI colours removed). */
export function parseCompilerOutput(output: string): CompilerMessage[] {
  const messages: CompilerMessage[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, "");
    const m = GCC_LINE.exec(line);
    if (!m) continue;
    const kind = m[4];
    messages.push({
      file: m[1],
      line: Number(m[2]),
      column: Number(m[3]),
      severity: kind === "fatal error" ? "error" : (kind as CompilerMessage["severity"]),
      message: m[5],
    });
  }
  return messages;
}

/** Headers reported missing (`fatal error: Servo.h: No such file or directory`) → ["Servo.h"]. */
export function missingHeaders(messages: CompilerMessage[]): string[] {
  const names = new Set<string>();
  for (const m of messages) {
    const hit = /^([\w.\-/]+\.h): No such file or directory/.exec(m.message);
    if (hit) names.add(path.posix.basename(hit[1]));
  }
  return [...names];
}

/** Resolves a gcc-reported file against the sketch folder (our #line paths are relative to it). */
export function resolveReportedFile(file: string, sketchDir: string): string {
  return path.isAbsolute(file) || /^[A-Za-z]:[\\/]/.test(file) ? path.normalize(file) : path.resolve(sketchDir, file);
}
