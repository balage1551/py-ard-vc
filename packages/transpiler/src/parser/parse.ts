import { BaseErrorListener, CharStream, CommonTokenStream, type ATNSimulator, type Recognizer, type Token } from "antlr4ng";
import { PySubsetLexer } from "../generated/PySubsetLexer.js";
import { FileContext, PySubsetParser } from "../generated/PySubsetParser.js";
import type { Diagnostic } from "../diagnostics.js";

export interface ParseResult {
  tree: FileContext;
  diagnostics: Diagnostic[];
}

class CollectingErrorListener extends BaseErrorListener {
  constructor(private readonly diagnostics: Diagnostic[]) {
    super();
  }

  override syntaxError<S extends Token, T extends ATNSimulator>(
    _recognizer: Recognizer<T>,
    offendingSymbol: S | null,
    line: number,
    column: number,
    msg: string,
  ): void {
    const length =
      offendingSymbol && offendingSymbol.type !== -1 && offendingSymbol.stop >= offendingSymbol.start
        ? offendingSymbol.stop - offendingSymbol.start + 1
        : 1;
    this.diagnostics.push({ severity: "error", line, column, length, message: msg, source: "syntax" });
  }
}

/** Parses py-ard Python source. Never throws on bad input; problems are returned as diagnostics. */
export function parse(source: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const listener = new CollectingErrorListener(diagnostics);

  const lexer = new PySubsetLexer(CharStream.fromString(source));
  lexer.removeErrorListeners();
  lexer.addErrorListener(listener);

  const parser = new PySubsetParser(new CommonTokenStream(lexer));
  parser.removeErrorListeners();
  parser.addErrorListener(listener);

  const tree = parser.file();
  diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
  return { tree, diagnostics };
}
