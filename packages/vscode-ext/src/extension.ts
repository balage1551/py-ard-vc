import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { isSourceFile, lineFileFor, sketchPathFor, transpile, type Diagnostic } from "@py-ard/transpiler";

let diagnostics: vscode.DiagnosticCollection;

export function activate(context: vscode.ExtensionContext): void {
  diagnostics = vscode.languages.createDiagnosticCollection("py-ard");
  context.subscriptions.push(diagnostics);

  context.subscriptions.push(
    vscode.commands.registerCommand("pyArd.transpile", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isPyArd(editor.document)) {
        void vscode.window.showWarningMessage("py-ard: open a .ard.py file first.");
        return;
      }
      const target = transpileDocument(editor.document);
      if (!target) {
        void vscode.window.showErrorMessage("py-ard: the sketch has errors — see the Problems panel.");
        return;
      }
      const choice = await vscode.window.showInformationMessage(`py-ard: wrote ${path.basename(target)}`, "Open");
      if (choice === "Open") {
        await vscode.window.showTextDocument(vscode.Uri.file(target), { viewColumn: vscode.ViewColumn.Beside, preview: true });
      }
    }),

    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (!isPyArd(doc)) return;
      if (config().get<boolean>("transpileOnSave", false)) transpileDocument(doc);
      else check(doc);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => diagnostics.delete(doc.uri)),
  );
}

export function deactivate(): void {}

/** Only *.ard.py files are py-ard sources; ordinary Python files are left alone. */
function isPyArd(doc: vscode.TextDocument): boolean {
  return doc.uri.scheme === "file" && isSourceFile(doc.uri.fsPath);
}

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("pyArd");
}

/** Transpiles and writes the .ino; returns its path, or undefined on errors. */
function transpileDocument(doc: vscode.TextDocument): string | undefined {
  const file = doc.uri.fsPath;
  const result = transpile(doc.getText(), {
    fileName: file,
    lineFile: lineFileFor(file),
    headerOverrides: config().get<Record<string, string>>("headerOverrides", {}),
  });
  publish(doc, result.diagnostics);
  if (result.code === undefined) return undefined;
  const target = sketchPathFor(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, result.code);
  return target;
}

/** Checks without writing anything. */
function check(doc: vscode.TextDocument): void {
  publish(doc, transpile(doc.getText(), { fileName: doc.uri.fsPath }).diagnostics);
}

function publish(doc: vscode.TextDocument, found: Diagnostic[]): void {
  diagnostics.set(doc.uri, found.map(toVsDiagnostic));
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
