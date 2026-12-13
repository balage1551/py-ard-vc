import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { isSourceFile, lineFileFor, sketchPathFor, transpile, type Diagnostic } from "@py-ard/transpiler";
import {
  findArduinoCli, missingHeaders, parseBoardList, parseBoardListAll, parseCompilerOutput, resolveReportedFile, runCli,
  type ArduinoCli, type CompilerMessage, type Port,
} from "./arduino.js";
import { findLibraryForHeader, registerLibraryCommands, type LibraryDeps } from "./libraryCommands.js";
import { expandPath, globalCliArgs, isBareCommand, libraryArgs } from "./settings.js";
import { DEFAULT_STUBS_DIR, hasCoreStubs, writeCoreStubs, writeLibraryStubs, type LibraryStubResult } from "./stubFiles.js";

let context: vscode.ExtensionContext;
let transpileDiagnostics: vscode.DiagnosticCollection;
let compileDiagnostics: vscode.DiagnosticCollection;
let output: vscode.OutputChannel;
let boardItem: vscode.StatusBarItem;
let portItem: vscode.StatusBarItem;
let monitor: { terminal: vscode.Terminal; port: string } | undefined;
let busy = false;

export function activate(ctx: vscode.ExtensionContext): void {
  context = ctx;
  transpileDiagnostics = vscode.languages.createDiagnosticCollection("py-ard");
  compileDiagnostics = vscode.languages.createDiagnosticCollection("py-ard (compiler)");
  output = vscode.window.createOutputChannel("py-ard");

  boardItem = vscode.window.createStatusBarItem("pyArd.board", vscode.StatusBarAlignment.Left, 50);
  boardItem.name = "py-ard Board";
  boardItem.command = "pyArd.selectBoard";
  portItem = vscode.window.createStatusBarItem("pyArd.port", vscode.StatusBarAlignment.Left, 49);
  portItem.name = "py-ard Port";
  portItem.command = "pyArd.selectPort";

  ctx.subscriptions.push(
    transpileDiagnostics, compileDiagnostics, output, boardItem, portItem,
    command("pyArd.transpile", transpileCommand),
    command("pyArd.compile", async () => void (await compile())),
    command("pyArd.upload", upload),
    command("pyArd.selectBoard", selectBoard),
    command("pyArd.selectPort", selectPort),
    command("pyArd.monitor", openMonitor),
    command("pyArd.addStubs", () => addStubs()),
    ...registerLibraryCommands(libraryDeps),

    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (!isPyArd(doc)) return;
      if (config(doc.uri).get<boolean>("transpileOnSave", false)) transpileDocument(doc);
      else check(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => transpileDiagnostics.delete(doc.uri)),
    vscode.window.onDidChangeActiveTextEditor(() => updateStatusBar()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("pyArd")) updateStatusBar();
    }),
    vscode.window.onDidCloseTerminal((t) => {
      if (monitor?.terminal === t) monitor = undefined;
    }),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (!isPyArd(doc)) return;
      check(doc);
      void offerStubs(doc);
    }),
    // check while typing, shortly after the last keystroke
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (isPyArd(e.document) && e.contentChanges.length > 0 && config(e.document.uri).get<boolean>("checkWhileTyping", true)) {
        scheduleCheck(e.document);
      }
    }),
    { dispose: () => pendingChecks.forEach((t) => clearTimeout(t)) },
  );
  updateStatusBar();
  for (const doc of vscode.workspace.textDocuments) if (isPyArd(doc)) check(doc);
  const active = vscode.window.activeTextEditor?.document;
  if (active && isPyArd(active)) void offerStubs(active);
}

const pendingChecks = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleCheck(doc: vscode.TextDocument): void {
  const key = doc.uri.toString();
  clearTimeout(pendingChecks.get(key));
  pendingChecks.set(
    key,
    setTimeout(() => {
      pendingChecks.delete(key);
      if (!doc.isClosed) check(doc);
    }, 300),
  );
}

export function deactivate(): void {}

function command(id: string, run: () => unknown): vscode.Disposable {
  return vscode.commands.registerCommand(id, async () => {
    try {
      await run();
    } catch (e) {
      void vscode.window.showErrorMessage(`py-ard: ${(e as Error).message}`);
    }
  });
}

/** py-ard settings for a file (multi-root workspaces can set them per folder). */
function config(scope?: vscode.Uri): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("pyArd", scope);
}

/** The active .ard.py, as the scope for settings of commands that don't take a file. */
function activeScope(): vscode.Uri | undefined {
  const doc = vscode.window.activeTextEditor?.document;
  return doc && isPyArd(doc) ? doc.uri : undefined;
}

function workspaceFolderOf(scope?: vscode.Uri): string | undefined {
  return ((scope && vscode.workspace.getWorkspaceFolder(scope)) ?? vscode.workspace.workspaceFolders?.[0])?.uri.fsPath;
}

/** A path setting with ~, ${userHome}, ${workspaceFolder}, ${env:X} expanded; relative = to the workspace folder. */
function pathSetting(key: string, scope?: vscode.Uri, fallback = ""): string {
  return expandPath(config(scope).get<string>(key, fallback) || fallback, { workspaceFolder: workspaceFolderOf(scope) });
}

function pathListSetting(key: string, scope?: vscode.Uri): string[] {
  const folder = workspaceFolderOf(scope);
  return (config(scope).get<string[]>(key, []) ?? []).map((p) => expandPath(p, { workspaceFolder: folder })).filter(Boolean);
}

function stringListSetting(key: string, scope?: vscode.Uri): string[] {
  return (config(scope).get<string[]>(key, []) ?? []).filter((a) => typeof a === "string" && a !== "");
}

/**
 * Board and port are saved where they are already set (a folder of a multi-root workspace), else in the
 * workspace when one is open, else in the user settings.
 */
async function saveSetting(key: string, value: unknown, scope = activeScope()): Promise<void> {
  const c = config(scope);
  const target =
    c.inspect(key)?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : vscode.workspace.workspaceFolders?.length
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
  await c.update(key, value, target);
}

/** Only *.ard.py files are py-ard sources; ordinary Python files are left alone. */
function isPyArd(doc: vscode.TextDocument): boolean {
  return doc.uri.scheme === "file" && isSourceFile(doc.uri.fsPath);
}

function activeSource(): vscode.TextDocument | undefined {
  const doc = vscode.window.activeTextEditor?.document;
  if (doc && isPyArd(doc)) return doc;
  void vscode.window.showWarningMessage("py-ard: open a .ard.py file first.");
  return undefined;
}

// ================================================================ transpile

async function transpileCommand(): Promise<void> {
  const doc = activeSource();
  if (!doc) return;
  const target = transpileDocument(doc);
  if (!target) {
    void vscode.window.showErrorMessage("py-ard: the sketch has errors — see the Problems panel.");
    return;
  }
  const choice = await vscode.window.showInformationMessage(`py-ard: wrote ${path.basename(target)}`, "Open");
  if (choice === "Open") {
    await vscode.window.showTextDocument(vscode.Uri.file(target), { viewColumn: vscode.ViewColumn.Beside, preview: true });
  }
}

/** Transpiles and writes the .ino; returns its path, or undefined on errors. */
function transpileDocument(doc: vscode.TextDocument): string | undefined {
  const file = doc.uri.fsPath;
  const c = config(doc.uri);
  const result = transpile(doc.getText(), {
    fileName: file,
    lineFile: lineFileFor(file),
    headerOverrides: c.get<Record<string, string>>("headerOverrides", {}),
    serialBaud: c.get<boolean>("autoSerialBegin", true) ? c.get<number>("monitorBaudRate", 9600) : 0,
    lineDirectives: c.get<boolean>("lineDirectives", true),
    comments: c.get<boolean>("keepComments", true),
  });
  transpileDiagnostics.set(doc.uri, result.diagnostics.map(toVsDiagnostic));
  if (result.code === undefined) return undefined;
  const target = sketchPathFor(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, result.code);
  return target;
}

/** Checks without writing anything. */
function check(doc: vscode.TextDocument): void {
  transpileDiagnostics.set(doc.uri, transpile(doc.getText(), { fileName: doc.uri.fsPath }).diagnostics.map(toVsDiagnostic));
}

function toVsDiagnostic(d: Diagnostic): vscode.Diagnostic {
  const line = Math.max(0, d.line - 1);
  const range = new vscode.Range(line, d.column, line, d.column + d.length);
  const severity =
    d.severity === "error"
      ? vscode.DiagnosticSeverity.Error
      : d.severity === "warning"
        ? vscode.DiagnosticSeverity.Warning
        : vscode.DiagnosticSeverity.Information;
  const result = new vscode.Diagnostic(range, d.message, severity);
  result.source = "py-ard";
  return result;
}

// ================================================================ arduino-cli

/** arduino-cli from the settings, or an error message saying what is wrong. */
function resolveCli(scope?: vscode.Uri): { cli: ArduinoCli } | { error: string; setting: string } {
  const raw = config(scope).get<string>("arduinoCliPath", "arduino-cli").trim() || "arduino-cli";
  const setting = isBareCommand(raw) ? raw : expandPath(raw, { workspaceFolder: workspaceFolderOf(scope) });
  const exe = findArduinoCli(setting);
  if (!exe) {
    const how =
      process.platform === "win32"
        ? "winget install --id ArduinoSA.CLI -e --source winget"
        : process.platform === "darwin"
          ? "brew install arduino-cli"
          : "see arduino.github.io/arduino-cli/latest/installation";
    const where = raw === "arduino-cli" ? "arduino-cli not found" : `arduino-cli not found at "${setting}"`;
    return { error: `${where}. Install it (${how}) or set pyArd.arduinoCliPath.`, setting: "pyArd.arduinoCliPath" };
  }
  const configFile = pathSetting("arduinoCliConfigFile", scope);
  if (configFile && !fs.existsSync(configFile)) {
    return { error: `the arduino-cli config file "${configFile}" does not exist.`, setting: "pyArd.arduinoCliConfigFile" };
  }
  return { cli: { exe, globalArgs: globalCliArgs(configFile) } };
}

function requireCli(scope = activeScope()): ArduinoCli | undefined {
  const r = resolveCli(scope);
  if ("cli" in r) return r.cli;
  void vscode.window
    .showErrorMessage(`py-ard: ${r.error}`, "Open Settings")
    .then((c) => c && vscode.commands.executeCommand("workbench.action.openSettings", r.setting));
  return undefined;
}

async function requireFqbn(scope?: vscode.Uri): Promise<string | undefined> {
  return config(scope).get<string>("fqbn") || (await selectBoard());
}

interface Compiled {
  cli: ArduinoCli;
  fqbn: string;
  buildPath: string;
  sketchDir: string;
  scope: vscode.Uri;
}

/** Transpiles the active .ard.py and compiles the sketch. Returns undefined on failure. */
async function compile(): Promise<Compiled | undefined> {
  if (busy) {
    void vscode.window.showWarningMessage("py-ard: arduino-cli is already running.");
    return undefined;
  }
  const doc = activeSource();
  if (!doc) return undefined;
  if (doc.isDirty) await doc.save();
  compileDiagnostics.clear();
  const ino = transpileDocument(doc);
  if (!ino) {
    void vscode.window.showErrorMessage("py-ard: the sketch has errors — see the Problems panel.");
    return undefined;
  }
  const scope = doc.uri;
  const cli = requireCli(scope);
  if (!cli) return undefined;
  const fqbn = await requireFqbn(scope);
  if (!fqbn) return undefined;

  const sketchDir = path.dirname(ino);
  const hash = createHash("sha1").update(sketchDir.toLowerCase()).digest("hex").slice(0, 8);
  const buildRoot = pathSetting("buildPath", scope) || path.join(context.globalStorageUri.fsPath, "build");
  const buildPath = path.join(buildRoot, `${path.basename(sketchDir)}-${hash}`);
  const warnings = config(scope).get<string>("compileWarnings", "default");
  const args = [
    "compile", "--fqbn", fqbn, "--build-path", buildPath, "--warnings", warnings,
    ...libraryArgs(pathListSetting("libraryPaths", scope)),
    ...stringListSetting("compileExtraArgs", scope),
    sketchDir,
  ];

  const result = await runWithProgress(`Compiling ${path.basename(sketchDir)} for ${fqbn}`, cli, args);
  if (!result) return undefined;
  const messages = parseCompilerOutput(result.stdout + "\n" + result.stderr);
  publishCompilerMessages(messages, sketchDir);

  if (result.code !== 0) {
    const missing = missingHeaders(messages);
    if (missing.length) {
      void offerHeaderInstall(missing);
    } else {
      void vscode.window.showErrorMessage("py-ard: compilation failed — see the Problems panel.", "Show Output").then((c) => c && output.show());
    }
    return undefined;
  }
  const size = /Sketch uses .*?\(\d+%\)/.exec(result.stdout)?.[0];
  vscode.window.setStatusBarMessage(`$(check) py-ard: compiled${size ? ` — ${size}` : ""}`, 8000);
  return { cli, fqbn, buildPath, sketchDir, scope };
}

async function upload(): Promise<void> {
  const compiled = await compile();
  if (!compiled) return;
  const port = config(compiled.scope).get<string>("port") || (await selectPort());
  if (!port) return;

  // An open serial monitor locks the port; close it for the upload and reopen it afterwards.
  const reopenMonitor = monitor !== undefined;
  if (monitor) {
    monitor.terminal.dispose();
    monitor = undefined;
    await delay(500);
  }
  const args = [
    "upload", "-p", port, "--fqbn", compiled.fqbn, "--input-dir", compiled.buildPath,
    ...stringListSetting("uploadExtraArgs", compiled.scope),
  ];
  const result = await runWithProgress(`Uploading to ${port}`, compiled.cli, args);
  if (!result) return;
  if (result.code !== 0) {
    void vscode.window
      .showErrorMessage(`py-ard: upload to ${port} failed. Is the board on this port, and is no other program (e.g. the Arduino IDE serial monitor) using it?`, "Select Port", "Show Output")
      .then((c) => {
        if (c === "Select Port") void selectPort();
        else if (c) output.show();
      });
    return;
  }
  vscode.window.setStatusBarMessage(`$(check) py-ard: uploaded to ${port}`, 8000);
  if (reopenMonitor) await openMonitor();
}

async function runWithProgress(title: string, cli: ArduinoCli, args: string[]) {
  busy = true;
  output.clear();
  output.appendLine(`> ${quoteArgs([cli.exe, ...cli.globalArgs, ...args])}`);
  try {
    return await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `py-ard: ${title}…`, cancellable: true },
      async (_progress, token) => {
        const abort = new AbortController();
        token.onCancellationRequested(() => abort.abort());
        try {
          const result = await runCli(cli, args, { onOutput: (t) => output.append(t), signal: abort.signal });
          output.appendLine(`\n[exit code ${result.code}]`);
          return result;
        } catch (e) {
          if (abort.signal.aborted) {
            output.appendLine("\n[cancelled]");
            return undefined;
          }
          throw e;
        }
      },
    );
  } finally {
    busy = false;
  }
}

function publishCompilerMessages(messages: CompilerMessage[], sketchDir: string): void {
  const byFile = new Map<string, vscode.Diagnostic[]>();
  for (const m of messages) {
    const file = resolveReportedFile(m.file, sketchDir);
    const line = Math.max(0, m.line - 1);
    const range = lineRange(file, line, isSourceFile(file) ? undefined : m.column - 1);
    const severity = m.severity === "error" ? vscode.DiagnosticSeverity.Error : m.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information;
    const d = new vscode.Diagnostic(range, m.message, severity);
    d.source = "arduino-cli";
    const list = byFile.get(file) ?? [];
    list.push(d);
    byFile.set(file, list);
  }
  for (const [file, list] of byFile) compileDiagnostics.set(vscode.Uri.file(file), list);
}

/**
 * Range for a compiler message. gcc's column refers to the generated C++, so in a .ard.py the
 * whole line (without indentation) is marked; in other files the reported column is used.
 */
function lineRange(file: string, line: number, column?: number): vscode.Range {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8").split(/\r?\n/)[line] ?? "";
  } catch {
    // file not readable: fall back to the start of the line
  }
  if (column !== undefined) return new vscode.Range(line, column, line, Math.max(column + 1, text.length));
  const start = text.length - text.trimStart().length;
  return new vscode.Range(line, start, line, Math.max(start + 1, text.trimEnd().length));
}

const libraryDeps: LibraryDeps = {
  requireCli: () => requireCli(),
  get output() {
    return output;
  },
  afterInstall: (message) => {
    void refreshAllLibraryStubs(); // new library → Pylance should know its classes
    const doc = vscode.window.activeTextEditor?.document;
    const canCompile = doc !== undefined && isPyArd(doc);
    void vscode.window
      .showInformationMessage(`py-ard: ${message}.`, ...(canCompile ? ["Compile"] : []))
      .then((c) => {
        if (c === "Compile") void compile();
      });
  },
};

async function offerHeaderInstall(headers: string[]): Promise<void> {
  const header = headers[0];
  const more = headers.length > 1 ? ` (also missing: ${headers.slice(1).join(", ")})` : "";
  const find = `Find Library for ${header}`;
  const choice = await vscode.window.showErrorMessage(`py-ard: ${header} not found — a library is missing${more}.`, find, "Show Output");
  if (choice === "Show Output") output.show();
  else if (choice === find) await findLibraryForHeader(libraryDeps, header);
}

// ================================================================ board / port / monitor

async function selectBoard(): Promise<string | undefined> {
  const cli = requireCli();
  if (!cli) return undefined;
  type Item = vscode.QuickPickItem & { fqbn?: string };
  const pick = vscode.window.createQuickPick<Item>();
  pick.title = "py-ard: Select Board";
  pick.placeholder = "Board (fully qualified board name)";
  pick.matchOnDescription = true;
  pick.busy = true;
  pick.show();

  const [connected, installed] = await Promise.all([
    runCli(cli, ["board", "list", "--format", "json"]).then((r) => (r.code === 0 ? parseBoardList(r.stdout) : [])).catch(() => [] as Port[]),
    runCli(cli, ["board", "listall", "--format", "json"]).then((r) => (r.code === 0 ? parseBoardListAll(r.stdout) : [])).catch(() => []),
  ]);
  const current = config(activeScope()).get<string>("fqbn");
  const items: Item[] = [];
  const detected = connected.flatMap((p) => p.boards.map((b) => ({ label: `$(plug) ${b.name}`, description: `${b.fqbn} on ${p.address}`, fqbn: b.fqbn })));
  if (detected.length) items.push({ label: "Connected", kind: vscode.QuickPickItemKind.Separator }, ...detected);
  items.push({ label: "Installed boards", kind: vscode.QuickPickItemKind.Separator });
  items.push(...installed.map((b) => ({ label: b.name, description: b.fqbn + (b.fqbn === current ? " (current)" : ""), fqbn: b.fqbn })));
  if (!installed.length) items.push({ label: "No boards installed — run: arduino-cli core install arduino:avr" });
  pick.items = items;
  pick.busy = false;

  const chosen = await new Promise<Item | undefined>((resolve) => {
    pick.onDidAccept(() => resolve(pick.selectedItems[0]));
    pick.onDidHide(() => resolve(undefined));
  });
  pick.dispose();
  if (!chosen?.fqbn) return undefined;
  await saveSetting("fqbn", chosen.fqbn);
  return chosen.fqbn;
}

async function selectPort(): Promise<string | undefined> {
  const cli = requireCli();
  if (!cli) return undefined;
  const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "py-ard: looking for boards" }, () =>
    runCli(cli, ["board", "list", "--format", "json"]),
  );
  const ports = result.code === 0 ? parseBoardList(result.stdout) : [];
  if (!ports.length) {
    void vscode.window.showWarningMessage("py-ard: no serial ports found. Plug in the board (clone boards with a CH340/CP210x chip may need a USB driver).");
    return undefined;
  }
  type Item = vscode.QuickPickItem & { port: Port };
  const chosen = await vscode.window.showQuickPick<Item>(
    ports.map((p) => ({
      label: p.address,
      description: p.boards.map((b) => b.name).join(", ") || p.protocolLabel,
      detail: p.boards.length ? p.boards.map((b) => b.fqbn).join(", ") : undefined,
      port: p,
    })),
    { title: "py-ard: Select Port", placeHolder: "Serial port of the board" },
  );
  if (!chosen) return undefined;
  await saveSetting("port", chosen.port.address);

  const board = chosen.port.boards.length === 1 ? chosen.port.boards[0] : undefined;
  if (board && board.fqbn !== config(activeScope()).get<string>("fqbn")) {
    const use = `Use ${board.name}`;
    void vscode.window
      .showInformationMessage(`py-ard: ${chosen.port.address} has an ${board.name} (${board.fqbn}).`, use)
      .then((c) => {
        if (c === use) void saveSetting("fqbn", board.fqbn);
      });
  }
  return chosen.port.address;
}

async function openMonitor(): Promise<void> {
  const scope = activeScope();
  const cli = requireCli(scope);
  if (!cli) return;
  const port = config(scope).get<string>("port") || (await selectPort());
  if (!port) return;
  monitor?.terminal.dispose();
  const baud = config(scope).get<number>("monitorBaudRate", 9600);
  const terminal = vscode.window.createTerminal({
    name: `Serial Monitor ${port}`,
    shellPath: cli.exe,
    shellArgs: [...cli.globalArgs, "monitor", "-p", port, "-c", `baudrate=${baud}`, ...stringListSetting("monitorExtraArgs", scope)],
    iconPath: new vscode.ThemeIcon("plug"),
  });
  monitor = { terminal, port };
  terminal.show(true);
}

function updateStatusBar(): void {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || !isPyArd(doc)) {
    boardItem.hide();
    portItem.hide();
    return;
  }
  const fqbn = config(doc.uri).get<string>("fqbn");
  const port = config(doc.uri).get<string>("port");
  boardItem.text = `$(circuit-board) ${fqbn || "Select board"}`;
  boardItem.tooltip = "py-ard: board (click to change)";
  portItem.text = `$(plug) ${port || "Select port"}`;
  portItem.tooltip = "py-ard: upload / monitor port (click to change)";
  boardItem.show();
  portItem.show();
}

// ================================================================ Pylance stubs

const stubsAskedThisSession = new Set<string>();

/**
 * Offers the stubs when a .ard.py is opened in a folder whose stubs folder lacks them (or has the layout of
 * 0.2.2 and earlier, with __builtins__.pyi in the folder root): once per session, or never again after
 * "Don't Ask Again".
 */
async function offerStubs(doc: vscode.TextDocument): Promise<void> {
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  if (!folder || !config(folder.uri).get<boolean>("offerStubs", true)) return;
  const stubsDir = stubsDirOf(folder);
  if (hasCoreStubs(stubsDir)) {
    // a shared stubs folder, filled from another project: point this one's Pylance at it too
    if (!isInside(folder.uri.fsPath, stubsDir) && config(folder.uri).get<boolean>("configurePylance", true)) await configurePylance(folder, stubsDir);
    return;
  }
  const key = folder.uri.toString();
  if (stubsAskedThisSession.has(key) || context.workspaceState.get(`stubsNever:${key}`)) return;
  stubsAskedThisSession.add(key);
  const choice = await vscode.window.showInformationMessage(
    `py-ard: Pylance does not know the Arduino API and libraries yet (pinMode, Serial, lcd.print, …). Add stubs to ${folder.name}?`,
    "Add Stubs",
    "Don't Ask Again",
  );
  if (choice === "Add Stubs") await addStubs(folder);
  else if (choice === "Don't Ask Again") await context.workspaceState.update(`stubsNever:${key}`, true);
}

/** Writes core + library stubs into the stubs folder and points Pylance at it. */
async function addStubs(folder?: vscode.WorkspaceFolder): Promise<void> {
  const doc = vscode.window.activeTextEditor?.document;
  folder ??= (doc && vscode.workspace.getWorkspaceFolder(doc.uri)) ?? vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    void vscode.window.showWarningMessage("py-ard: open a folder first; the stubs go into its root.");
    return;
  }
  const dir = folder.uri.fsPath;
  const stubsDir = stubsDirOf(folder);
  writeCoreStubs(context.asAbsolutePath("stubs"), stubsDir, dir);
  const libs = await refreshLibraryStubs(folder);
  if (config(folder.uri).get<boolean>("configurePylance", true)) await configurePylance(folder, stubsDir);

  const shown = isInside(dir, stubsDir) ? `${folder.name}/${path.relative(dir, stubsDir).replace(/\\/g, "/")}` : stubsDir;
  void vscode.window.showInformationMessage(
    `py-ard: Pylance stubs written to ${shown}: Arduino core${libs ? ` + ${libs.written.length} library headers` : ""}.`,
  );
}

/** Folder of the .pyi files (pyArd.stubsPath): default typings/ in the workspace folder, or a shared folder anywhere. */
function stubsDirOf(folder: vscode.WorkspaceFolder): string {
  return pathSetting("stubsPath", folder.uri, DEFAULT_STUBS_DIR);
}

/**
 * Points Pylance at the stubs folder when it is not its default (typings/), and silences "stub has no
 * source": library stubs have no Python source behind them, which is expected. Both go to the level where
 * pyArd.stubsPath is set, so a shared stubs folder set in the user settings needs no per-project settings.
 */
async function configurePylance(folder: vscode.WorkspaceFolder, stubsDir: string): Promise<void> {
  const python = vscode.workspace.getConfiguration("python.analysis", folder.uri);
  const target = settingTarget("stubsPath", folder.uri);
  const stubPath = isInside(folder.uri.fsPath, stubsDir) ? path.relative(folder.uri.fsPath, stubsDir).replace(/\\/g, "/") : stubsDir;
  if (stubPath !== DEFAULT_STUBS_DIR || python.get<string>("stubPath", DEFAULT_STUBS_DIR) !== DEFAULT_STUBS_DIR) {
    if (python.get<string>("stubPath") !== stubPath) await python.update("stubPath", stubPath, target);
  }
  const overrides = { ...(python.get<Record<string, string>>("diagnosticSeverityOverrides") ?? {}) };
  if (overrides.reportMissingModuleSource === undefined) {
    overrides.reportMissingModuleSource = "none";
    await python.update("diagnosticSeverityOverrides", overrides, target);
  }
}

/** The most specific level where a pyArd setting is set; the workspace folder when it is not set anywhere. */
function settingTarget(key: string, scope: vscode.Uri): vscode.ConfigurationTarget {
  const i = config(scope).inspect(key);
  if (i?.workspaceFolderValue === undefined && i?.workspaceValue !== undefined) return vscode.ConfigurationTarget.Workspace;
  if (i?.workspaceFolderValue === undefined && i?.workspaceValue === undefined && i?.globalValue !== undefined) {
    return vscode.ConfigurationTarget.Global;
  }
  return vscode.ConfigurationTarget.WorkspaceFolder;
}

/** Regenerates <stubs>/<Lib>.pyi from the installed libraries' headers. Returns undefined without arduino-cli. */
async function refreshLibraryStubs(folder: vscode.WorkspaceFolder): Promise<LibraryStubResult | undefined> {
  const r = resolveCli(folder.uri);
  if (!("cli" in r)) return undefined;
  try {
    return await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "py-ard: generating library stubs" }, () =>
      writeLibraryStubs(r.cli, stubsDirOf(folder), {
        fqbn: config(folder.uri).get<string>("fqbn"),
        libraryPaths: pathListSetting("libraryPaths", folder.uri),
      }),
    );
  } catch (e) {
    output.appendLine(`library stubs: ${(e as Error).message}`);
    return undefined;
  }
}

/** After a library install: refresh the library stubs of every folder that uses py-ard stubs. */
async function refreshAllLibraryStubs(): Promise<void> {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    if (hasCoreStubs(stubsDirOf(folder))) await refreshLibraryStubs(folder);
  }
}

// ================================================================ helpers

/** True when child is a folder strictly inside dir. */
function isInside(dir: string, child: string): boolean {
  const rel = path.relative(dir, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function quoteArgs(args: string[]): string {
  return args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ");
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
