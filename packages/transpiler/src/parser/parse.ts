import { BaseErrorListener, CharStream, CommonTokenStream, type ATNSimulator, type Recognizer, type Token } from "antlr4ng";
import { PySubsetLexer } from "../generated/PySubsetLexer.js";
import { FileContext, PySubsetParser } from "../generated/PySubsetParser.js";
import type { Diagnostic } from "../diagnostics.js";
import type { SourceComment } from "./PySubsetLexerBase.js";
import { friendlySyntaxMessage } from "./syntaxMessages.js";

export interface ParseResult {
  tree: FileContext;
  diagnostics: Diagnostic[];
  /** `#` comments in source order. */
  comments: SourceComment[];
  /** Lines on which a token starts, ascending. */
  codeLines: number[];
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
    const tok = offendingSymbol;
    const visible = tok && tok.type !== PySubsetLexer.EOF && tok.type !== PySubsetLexer.DEDENT && tok.stop >= tok.start;
    const length = visible && tok.type !== PySubsetLexer.NEWLINE ? tok.stop - tok.start + 1 : 1;
    const message = friendlySyntaxMessage({ antlrMessage: msg, offending: tok });
    this.diagnostics.push({ severity: "error", line, column, length, message, source: "syntax" });
  }
}

/**
 * Parses py-ard Python source. Never throws on bad input; problems are returned as diagnostics.
 * Like Python, only the first syntax error is reported: later ones are usually follow-up noise.
 */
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
  return { tree, diagnostics: diagnostics.slice(0, 1), comments: [...lexer.comments], codeLines: [...lexer.codeLines] };
}
