import * as vscode from "vscode";
import { parse, sketchPathFor, type Diagnostic } from "@py-ard/transpiler";

let diagnostics: vscode.DiagnosticCollection;

export function activate(context: vscode.ExtensionContext): void {
  diagnostics = vscode.languages.createDiagnosticCollection("py-ard");
  context.subscriptions.push(diagnostics);

  context.subscriptions.push(
    vscode.commands.registerCommand("pyArd.transpile", () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== "python") {
        void vscode.window.showWarningMessage("py-ard: open a Python file first.");
        return;
      }
      const errors = check(editor.document);
      if (errors > 0) {
        void vscode.window.showErrorMessage(`py-ard: ${errors} syntax error(s) — see the Problems panel.`);
        return;
      }
      const target = sketchPathFor(editor.document.uri.fsPath);
      void vscode.window.showInformationMessage(`py-ard: parsed OK. Emitter not implemented yet (target: ${target}).`);
    }),

    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId === "python") {
        check(doc);
      }
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => diagnostics.delete(doc.uri)),
  );
}

export function deactivate(): void {}

/** Parses the document, publishes diagnostics, returns the number of errors. */
function check(doc: vscode.TextDocument): number {
  const { diagnostics: found } = parse(doc.getText());
  diagnostics.set(doc.uri, found.map(toVsDiagnostic));
  return found.filter((d) => d.severity === "error").length;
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
