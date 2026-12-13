/** Library installation commands: Library Manager search, kit ZIPs, and "which library has Foo.h?". */
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { runCli, type ArduinoCli } from "./arduino.js";
import { extractZip, inspectZip, installedAs, parseLibList, parseLibSearch, rankLibraries, type LibraryInfo, type ZipLibrary } from "./libraries.js";

export interface LibraryDeps {
  requireCli(): ArduinoCli | undefined;
  output: vscode.OutputChannel;
  /** Reports a successful install (e.g. with a "Compile" button); default: an information message. */
  afterInstall?(message: string): void;
}

const UNSAFE_INSTALL = { ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL: "true" };

export function registerLibraryCommands(deps: LibraryDeps): vscode.Disposable[] {
  const run = (f: () => Promise<unknown>) => async () => {
    try {
      await f();
    } catch (e) {
      void vscode.window.showErrorMessage(`py-ard: ${(e as Error).message}`);
    }
  };
  return [
    vscode.commands.registerCommand("pyArd.installLibrary", run(() => searchAndInstall(deps))),
    vscode.commands.registerCommand("pyArd.installLibraryZip", run(() => installZipCommand(deps))),
    vscode.commands.registerCommand("pyArd.installLibraryFolder", run(() => installFolderCommand(deps))),
  ];
}

// ================================================================ Library Manager

/** QuickPick that searches the Library Manager as you type; installs the chosen library. */
export async function searchAndInstall(deps: LibraryDeps, initialQuery = "", header?: string): Promise<void> {
  const cli = deps.requireCli();
  if (!cli) return;
  type Item = vscode.QuickPickItem & { lib?: LibraryInfo };
  const pick = vscode.window.createQuickPick<Item>();
  pick.title = "py-ard: Install Library";
  pick.placeholder = "Search the Arduino Library Manager (e.g. DHT, Servo, LiquidCrystal I2C)";
  pick.value = initialQuery;
  pick.matchOnDescription = true;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  const search = (query: string) => {
    clearTimeout(timer);
    if (query.trim().length < 2) {
      pick.items = [];
      return;
    }
    timer = setTimeout(async () => {
      const mine = ++generation;
      pick.busy = true;
      const result = await runCli(cli, ["lib", "search", query.trim(), "--format", "json"]).catch(() => undefined);
      if (mine !== generation) return;
      pick.busy = false;
      const libs = result?.code === 0 ? rankLibraries(parseLibSearch(result.stdout), query.trim(), header).slice(0, 100) : [];
      pick.items = libs.length
        ? libs.map((l) => ({
            label: l.name,
            description: `${l.version}${l.author ? ` — ${l.author}` : ""}${header && l.providesIncludes.includes(header) ? `  $(check) provides ${header}` : ""}`,
            detail: l.sentence,
            alwaysShow: true, // results match on name *or* description; don't let the QuickPick filter them out
            lib: l,
          }))
        : [{ label: `No library found for "${query}"`, alwaysShow: true }];
    }, 350);
  };
  pick.onDidChangeValue(search);
  pick.show();
  search(initialQuery);

  const chosen = await new Promise<Item | undefined>((resolve) => {
    pick.onDidAccept(() => resolve(pick.selectedItems[0]));
    pick.onDidHide(() => resolve(undefined));
  });
  pick.dispose();
  if (!chosen?.lib) return;
  await installByName(deps, cli, chosen.lib);
}

async function installByName(deps: LibraryDeps, cli: ArduinoCli, lib: LibraryInfo): Promise<void> {
  const spec = lib.version ? `${lib.name}@${lib.version}` : lib.name;
  const ok = await withOutput(deps, `Installing ${spec}`, async (log) => {
    const r = await runCli(cli, ["lib", "install", spec], { onOutput: log });
    return r.code === 0;
  });
  if (ok) installed(deps, `installed ${spec}`);
  else failed(deps, `could not install ${spec}`);
}

// ================================================================ ZIP files

async function installZipCommand(deps: LibraryDeps): Promise<void> {
  const files = await vscode.window.showOpenDialog({
    title: "py-ard: Install Library from ZIP",
    canSelectMany: true,
    filters: { "Library ZIP": ["zip"] },
    defaultUri: defaultLibsFolder(),
    openLabel: "Install",
  });
  if (files?.length) await installZips(deps, files.map((f) => inspectFile(f.fsPath)));
}

async function installFolderCommand(deps: LibraryDeps): Promise<void> {
  const folder = await vscode.window.showOpenDialog({
    title: "py-ard: Install Libraries from Folder (all .zip files in it)",
    canSelectFolders: true,
    canSelectFiles: false,
    defaultUri: defaultLibsFolder(),
    openLabel: "Choose Folder",
  });
  if (!folder?.length) return;
  const dir = folder[0].fsPath;
  const zips = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".zip")).map((f) => inspectFile(path.join(dir, f)));
  if (!zips.length) {
    void vscode.window.showWarningMessage(`py-ard: no .zip files in ${dir}.`);
    return;
  }
  const cli = deps.requireCli();
  if (!cli) return;
  const list = await runCli(cli, ["lib", "list", "--all", "--format", "json"]).catch(() => undefined);
  const installedLibs = list?.code === 0 ? parseLibList(list.stdout) : [];

  type Item = vscode.QuickPickItem & { zip: ZipLibrary };
  const items: Item[] = zips.map((zip) => {
    const existing = installedAs(zip, installedLibs);
    let description = "new";
    let picked = true;
    if (existing?.location === "user") {
      description = `already installed (${existing.version || "?"})`;
      picked = false;
    } else if (existing) {
      description = `built into the Arduino tools (${existing.version}) — a kit copy would take priority`;
      picked = false;
    }
    return { label: path.basename(zip.file), description, detail: `${zip.name}: ${zip.headers.join(", ") || "no headers found"}`, picked, zip };
  });
  const chosen = await vscode.window.showQuickPick(items, {
    title: "py-ard: Install Libraries",
    placeHolder: "Libraries to install (new ones are preselected)",
    canPickMany: true,
  });
  if (chosen?.length) await installZips(deps, chosen.map((c) => c.zip));
}

/** Installs library ZIPs: via arduino-cli when the layout allows, else by extracting into the libraries folder. */
export async function installZips(deps: LibraryDeps, zips: ZipLibrary[]): Promise<void> {
  const cli = deps.requireCli();
  if (!cli) return;
  const done: string[] = [];
  const errors: string[] = [];
  await withOutput(deps, `Installing ${zips.length === 1 ? zips[0].name : `${zips.length} libraries`}`, async (log) => {
    let librariesDir: string | undefined;
    for (const zip of zips) {
      log(`\n== ${zip.file}\n`);
      try {
        if (zip.layout === "folder") {
          const r = await runCli(cli, ["lib", "install", "--zip-path", zip.file], { onOutput: log, env: UNSAFE_INSTALL });
          if (r.code !== 0) throw new Error(`arduino-cli exit code ${r.code}`);
        } else {
          // arduino-cli expects one top-level folder; this ZIP has its files at the root
          librariesDir ??= await userLibrariesDir(cli);
          const dest = path.join(librariesDir, zip.name);
          const n = extractZip(fs.readFileSync(zip.file), dest);
          log(`extracted ${n} files to ${dest}\n`);
        }
        done.push(zip.name);
      } catch (e) {
        log(`failed: ${(e as Error).message}\n`);
        errors.push(zip.name);
      }
    }
    return errors.length === 0;
  });
  if (done.length) installed(deps, `installed ${done.join(", ")}`);
  if (errors.length) failed(deps, `could not install ${errors.join(", ")}`);
}

async function userLibrariesDir(cli: ArduinoCli): Promise<string> {
  const r = await runCli(cli, ["config", "get", "directories.user"]);
  const dir = r.stdout.trim();
  if (r.code !== 0 || !dir) throw new Error("could not determine the Arduino sketchbook folder (arduino-cli config get directories.user)");
  return path.join(dir, "libraries");
}

const zipCache = new Map<string, { mtime: number; zip: ZipLibrary }>();

function inspectFile(file: string): ZipLibrary {
  const mtime = fs.statSync(file).mtimeMs;
  const cached = zipCache.get(file);
  if (cached?.mtime === mtime) return cached.zip;
  const zip = inspectZip(fs.readFileSync(file), file);
  zipCache.set(file, { mtime, zip });
  return zip;
}

function defaultLibsFolder(): vscode.Uri | undefined {
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    for (const candidate of [path.join(f.uri.fsPath, "libs"), path.join(f.uri.fsPath, "..", "libs"), f.uri.fsPath]) {
      if (fs.existsSync(candidate)) return vscode.Uri.file(path.resolve(candidate));
    }
  }
  return undefined;
}

// ================================================================ missing header after compile

/**
 * Offers libraries that provide a missing header: ZIPs in the workspace first (kit versions match the
 * lesson code), then Library Manager libraries whose index lists the header.
 */
export async function findLibraryForHeader(deps: LibraryDeps, header: string): Promise<void> {
  const cli = deps.requireCli();
  if (!cli) return;
  type Item = vscode.QuickPickItem & { zip?: ZipLibrary; lib?: LibraryInfo; search?: boolean };

  const [zips, libs, maybes] = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `py-ard: looking for a library with ${header}…` },
    async () => {
      const files = await vscode.workspace.findFiles("**/*.zip", "{**/node_modules/**,**/.git/**}", 500);
      const zipHits = files
        .map((f) => {
          try {
            return inspectFile(f.fsPath);
          } catch {
            return undefined;
          }
        })
        .filter((z): z is ZipLibrary => !!z && z.headers.some((h) => h.toLowerCase() === header.toLowerCase()));
      const stem = header.replace(/\.h$/i, "");
      const r = await runCli(cli, ["lib", "search", stem, "--format", "json"]).catch(() => undefined);
      const all = r?.code === 0 ? parseLibSearch(r.stdout) : [];
      const providers = rankLibraries(
        all.filter((l) => l.providesIncludes.some((h) => h.toLowerCase() === header.toLowerCase())),
        stem,
        header,
      );
      // many index entries list no headers at all (e.g. Adafruit's "DHT sensor library"): offer name matches too
      const maybes = rankLibraries(
        all.filter((l) => l.providesIncludes.length === 0 && l.name.toLowerCase().includes(stem.toLowerCase())),
        stem,
      );
      return [zipHits, providers, maybes] as const;
    },
  );

  const items: Item[] = [];
  if (zips.length) {
    items.push({ label: "ZIP files in this workspace", kind: vscode.QuickPickItemKind.Separator });
    items.push(...zips.map((z) => ({ label: `$(file-zip) ${path.basename(z.file)}`, description: vscode.workspace.asRelativePath(z.file), detail: z.headers.join(", "), zip: z })));
  }
  const libItem = (l: LibraryInfo): Item => ({ label: `$(library) ${l.name}`, description: `${l.version}${l.author ? ` — ${l.author}` : ""}`, detail: l.sentence, lib: l });
  if (libs.length) {
    items.push({ label: `Library Manager: provides ${header}`, kind: vscode.QuickPickItemKind.Separator });
    items.push(...libs.slice(0, 30).map(libItem));
  }
  if (maybes.length) {
    items.push({ label: "Library Manager: name matches (the index lists no headers for these)", kind: vscode.QuickPickItemKind.Separator });
    items.push(...maybes.slice(0, 15).map(libItem));
  }
  items.push({ label: "", kind: vscode.QuickPickItemKind.Separator });
  items.push({ label: "$(search) Search the Library Manager…", search: true });

  const chosen = await vscode.window.showQuickPick(items, {
    title: `py-ard: Install a library that provides ${header}`,
    placeHolder: zips.length || libs.length || maybes.length ? "Choose a library" : `No library found for ${header} — search by name instead`,
    matchOnDescription: true,
  });
  if (!chosen) return;
  if (chosen.zip) await installZips(deps, [chosen.zip]);
  else if (chosen.lib) await installByName(deps, cli, chosen.lib);
  else if (chosen.search) await searchAndInstall(deps, header.replace(/\.h$/i, ""), header);
}

// ================================================================ helpers

async function withOutput<T>(deps: LibraryDeps, title: string, work: (log: (t: string) => void) => Promise<T>): Promise<T> {
  deps.output.clear();
  deps.output.appendLine(`> ${title}`);
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `py-ard: ${title}…` }, () =>
    work((t) => deps.output.append(t)),
  );
}

function installed(deps: LibraryDeps, message: string): void {
  if (deps.afterInstall) deps.afterInstall(message);
  else void vscode.window.showInformationMessage(`py-ard: ${message}.`);
}

function failed(deps: LibraryDeps, message: string): void {
  void vscode.window.showErrorMessage(`py-ard: ${message}.`, "Show Output").then((c) => c && deps.output.show());
}
