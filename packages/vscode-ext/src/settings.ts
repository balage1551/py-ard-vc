/**
 * Helpers for path-like settings. No vscode import — unit-tested.
 */
import * as os from "node:os";
import * as path from "node:path";

export interface PathVariables {
  /** Folder of the workspace the setting applies to (for `${workspaceFolder}` and relative paths). */
  workspaceFolder?: string;
  userHome?: string;
  env?: NodeJS.ProcessEnv;
}

/**
 * Expands `~`, `${userHome}`, `${workspaceFolder}` and `${env:NAME}` in a setting value, then makes a
 * relative result absolute against the workspace folder. Returns "" for an empty setting, and the value
 * unchanged when it is relative and there is no workspace folder.
 */
export function expandPath(value: string, vars: PathVariables = {}): string {
  const home = vars.userHome ?? os.homedir();
  const env = vars.env ?? process.env;
  let v = value.trim();
  if (!v) return "";
  if (v === "~" || v.startsWith("~/") || v.startsWith("~\\")) v = home + v.slice(1);
  v = v.replace(/\$\{(userHome|workspaceFolder|env:([A-Za-z_][\w]*))\}/g, (whole, name: string, envName?: string) => {
    if (name === "userHome") return home;
    if (name === "workspaceFolder") return vars.workspaceFolder ?? whole;
    return env[envName!] ?? "";
  });
  if (isAbsolute(v) || !vars.workspaceFolder || v.includes("${workspaceFolder}")) return v;
  return path.join(vars.workspaceFolder, v);
}

/** True for absolute paths of either platform (settings may be shared between machines). */
export function isAbsolute(p: string): boolean {
  return path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
}

/** True when a setting names a bare command ("arduino-cli") rather than a path. */
export function isBareCommand(p: string): boolean {
  return !/[\\/]/.test(p);
}

/** Global arduino-cli options that every invocation gets (e.g. `--config-file`). */
export function globalCliArgs(configFile: string): string[] {
  return configFile ? ["--config-file", configFile] : [];
}

/** `--libraries <dir>` for each extra library folder. */
export function libraryArgs(dirs: string[]): string[] {
  return dirs.flatMap((d) => ["--libraries", d]);
}
