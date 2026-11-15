import { CommonToken, Lexer, Token, type CharStream } from "antlr4ng";

/** A `#` comment: 1-based line, 0-based column, text after the `#`; `trailing` if code precedes it on its line. */
export interface SourceComment {
  line: number;
  column: number;
  text: string;
  trailing: boolean;
}

/**
 * Base class of the generated PySubsetLexer (see `superClass` in PySubsetLexer.g4).
 *
 * Implements Python's layout rules on top of the raw token stream:
 * - NEWLINE tokens (whose text is the line break plus the next line's indentation) become
 *   one logical NEWLINE followed by INDENT or DEDENT tokens as the indentation changes;
 * - blank lines and comment-only lines produce nothing;
 * - newlines inside (), [] and {} are ignored (implicit line joining);
 * - at EOF a final NEWLINE and all pending DEDENTs are emitted.
 *
 * Accepts LF, CRLF and CR line endings. Tabs advance to the next multiple of 8 (as CPython),
 * but mixing tabs and spaces within one indentation is reported as an error.
 */
export abstract class PySubsetLexerBase extends Lexer {
  /** `#` comments in source order (text without the `#`). */
  readonly comments: SourceComment[] = [];
  /** Lines on which a token starts (ascending): tells which comments end a block. */
  readonly codeLines: number[] = [];
  private lastCodeLine = 0;
  private readonly pending: Token[] = [];
  private indentStack: number[] = [0];
  private parenDepth = 0;
  private lastEmitted: Token | undefined;

  // Token types live as static fields on the generated subclass.
  private types!: {
    NEWLINE: number;
    INDENT: number;
    DEDENT: number;
    opens: Set<number>;
    closes: Set<number>;
  };

  constructor(input: CharStream) {
    super(input);
  }

  override reset(seekBack?: boolean): void {
    this.pending.length = 0;
    this.indentStack = [0];
    this.parenDepth = 0;
    this.lastEmitted = undefined;
    this.comments.length = 0;
    this.codeLines.length = 0;
    this.lastCodeLine = 0;
    super.reset(seekBack);
  }

  override nextToken(): Token {
    this.types ??= this.resolveTypes();
    while (this.pending.length === 0) {
      const token = super.nextToken();
      this.process(token);
    }
    const next = this.pending.shift()!;
    this.lastEmitted = next;
    return next;
  }

  private process(token: Token): void {
    const t = this.types;
    if (token.channel === Token.HIDDEN_CHANNEL) {
      // Comments: collected for the emitter, never passed to the parser.
      this.comments.push({
        line: token.line,
        column: token.column,
        text: (token.text ?? "").slice(1),
        trailing: this.lastCodeLine === token.line,
      });
      return;
    }
    if (token.type !== Token.EOF && token.type !== t.NEWLINE && token.line !== this.lastCodeLine) {
      this.lastCodeLine = token.line;
      this.codeLines.push(token.line);
    }
    if (token.type === Token.EOF) {
      this.handleEof(token);
    } else if (token.type === t.NEWLINE) {
      this.handleNewline(token);
    } else {
      if (t.opens.has(token.type)) {
        this.parenDepth++;
      } else if (t.closes.has(token.type) && this.parenDepth > 0) {
        this.parenDepth--;
      }
      if (this.lastEmitted === undefined && this.pending.length === 0 && token.column > 0) {
        this.reportError(token.line, token.column, "unexpected indent");
      }
      this.pending.push(token);
    }
  }

  private handleNewline(token: Token): void {
    if (this.parenDepth > 0) {
      return; // implicit line joining
    }
    const la = this.inputStream.LA(1);
    // Blank line or comment-only line: no logical line ends here (the next NEWLINE decides).
    // End of file: handleEof emits the final NEWLINE and DEDENTs.
    if (la === 0x0a /* \n */ || la === 0x0d /* \r */ || la === 0x23 /* # */ || la === Token.EOF) {
      return;
    }

    if (this.lastEmitted !== undefined || this.pending.length > 0) {
      this.pending.push(this.makeToken(this.types.NEWLINE, "\n", token.line, token.column, token.start, token.start));
    }

    const text = token.text ?? "";
    const indentText = text.replace(/^(\r\n|\r|\n)/, "");
    const width = this.indentWidth(indentText, token.line + 1);
    const line = this.line;
    const column = this.column;
    const top = this.indentStack[this.indentStack.length - 1];

    if (width > top) {
      this.indentStack.push(width);
      this.pending.push(this.makeToken(this.types.INDENT, indentText, line, 0, token.stop, token.stop));
    } else if (width < top) {
      while (width < this.indentStack[this.indentStack.length - 1]) {
        this.indentStack.pop();
        this.pending.push(this.makeToken(this.types.DEDENT, "", line, column, token.stop, token.stop));
      }
      if (width !== this.indentStack[this.indentStack.length - 1]) {
        this.reportError(line, column, "unindent does not match any outer indentation level");
        this.indentStack.push(width);
      }
    }
  }

  private handleEof(eof: Token): void {
    if (this.lastEmitted !== undefined && this.lastEmitted.type !== this.types.NEWLINE) {
      this.pending.push(this.makeToken(this.types.NEWLINE, "\n", eof.line, eof.column, eof.start, eof.start));
    }
    while (this.indentStack.length > 1) {
      this.indentStack.pop();
      this.pending.push(this.makeToken(this.types.DEDENT, "", eof.line, eof.column, eof.start, eof.start));
    }
    this.pending.push(eof);
  }

  private indentWidth(indent: string, line: number): number {
    if (indent.includes(" ") && indent.includes("\t")) {
      this.reportError(line, 0, "inconsistent use of tabs and spaces in indentation");
    }
    let width = 0;
    for (const ch of indent) {
      if (ch === "\t") {
        width = (Math.floor(width / 8) + 1) * 8;
      } else if (ch === "\f") {
        width = 0;
      } else {
        width++;
      }
    }
    return width;
  }

  private makeToken(type: number, text: string, line: number, column: number, start: number, stop: number): Token {
    const token = CommonToken.fromSource([this, this.inputStream], type, Token.DEFAULT_CHANNEL, start, stop);
    token.text = text;
    token.line = line;
    token.column = column;
    return token;
  }

  private reportError(line: number, column: number, message: string): void {
    this.errorListenerDispatch.syntaxError(this, null, line, column, message, null);
  }

  private resolveTypes(): PySubsetLexerBase["types"] {
    const c = this.constructor as unknown as Record<string, number>;
    const need = (name: string): number => {
      const value = c[name];
      if (typeof value !== "number") {
        throw new Error(`PySubsetLexerBase: generated lexer has no token type ${name}`);
      }
      return value;
    };
    return {
      NEWLINE: need("NEWLINE"),
      INDENT: need("INDENT"),
      DEDENT: need("DEDENT"),
      opens: new Set([need("OPEN_PAREN"), need("OPEN_BRACKET"), need("OPEN_BRACE")]),
      closes: new Set([need("CLOSE_PAREN"), need("CLOSE_BRACKET"), need("CLOSE_BRACE")]),
    };
  }
}
