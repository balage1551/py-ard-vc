import { CharStream, Token } from "antlr4ng";
import { describe, expect, it } from "vitest";
import { PySubsetLexer } from "../src/generated/PySubsetLexer.js";

/** Token stream as compact names: layout tokens by name, everything else by text. */
function lex(source: string): string[] {
  const lexer = new PySubsetLexer(CharStream.fromString(source));
  const errors: string[] = [];
  lexer.removeErrorListeners();
  lexer.addErrorListener({
    syntaxError: (_r, _s, line, col, msg) => errors.push(`${line}:${col} ${msg}`),
    reportAmbiguity: () => {},
    reportAttemptingFullContext: () => {},
    reportContextSensitivity: () => {},
  });
  const out: string[] = [];
  for (let t = lexer.nextToken(); ; t = lexer.nextToken()) {
    if (t.type === Token.EOF) {
      out.push("EOF");
      break;
    }
    const name = lexer.vocabulary.getSymbolicName(t.type) ?? "?";
    out.push(["NEWLINE", "INDENT", "DEDENT"].includes(name) ? name : t.text!);
  }
  return errors.length ? [...out, ...errors.map((e) => `ERROR ${e}`)] : out;
}

describe("layout (INDENT/DEDENT)", () => {
  it("indents and dedents a block, closing it at EOF", () => {
    expect(lex("def f():\n    x = 1\n    y = 2\n")).toEqual([
      "def", "f", "(", ")", ":", "NEWLINE",
      "INDENT", "x", "=", "1", "NEWLINE",
      "y", "=", "2", "NEWLINE",
      "DEDENT", "EOF",
    ]);
  });

  it("emits a final NEWLINE when the file has no trailing newline", () => {
    expect(lex("x = 1")).toEqual(["x", "=", "1", "NEWLINE", "EOF"]);
  });

  it("emits several DEDENTs when leaving nested blocks", () => {
    expect(lex("if a:\n  if b:\n    c()\nd()\n")).toEqual([
      "if", "a", ":", "NEWLINE",
      "INDENT", "if", "b", ":", "NEWLINE",
      "INDENT", "c", "(", ")", "NEWLINE",
      "DEDENT", "DEDENT", "d", "(", ")", "NEWLINE", "EOF",
    ]);
  });

  it("handles CRLF exactly like LF", () => {
    const lf = "def f():\n    x = 1\n\ny = 2\n";
    expect(lex(lf.replace(/\n/g, "\r\n"))).toEqual(lex(lf));
  });

  it("ignores blank lines, whitespace-only lines and comment-only lines", () => {
    expect(lex("# header\n\ndef f():\n\n    # inside\n    x = 1  # trailing\n   \n\ny = 2\n")).toEqual([
      "def", "f", "(", ")", ":", "NEWLINE",
      "INDENT", "x", "=", "1", "NEWLINE",
      "DEDENT", "y", "=", "2", "NEWLINE", "EOF",
    ]);
  });

  it("joins lines inside brackets and after a backslash", () => {
    expect(lex("x = foo(1,\n        2)\ny = 1 + \\\n    2\n")).toEqual([
      "x", "=", "foo", "(", "1", ",", "2", ")", "NEWLINE",
      "y", "=", "1", "+", "2", "NEWLINE", "EOF",
    ]);
  });

  it("treats a tab as indentation to the next multiple of 8", () => {
    expect(lex("if a:\n\tb()\n        c()\n")).toEqual([
      "if", "a", ":", "NEWLINE", "INDENT", "b", "(", ")", "NEWLINE", "c", "(", ")", "NEWLINE", "DEDENT", "EOF",
    ]);
  });

  it("reports mixed tabs and spaces in one indentation", () => {
    expect(lex("if a:\n \tb()\n").some((t) => t.includes("inconsistent use of tabs and spaces"))).toBe(true);
  });

  it("reports an unindent that matches no outer level", () => {
    expect(lex("if a:\n    b()\n  c()\n").some((t) => t.includes("unindent does not match"))).toBe(true);
  });

  it("reports an indented first line", () => {
    expect(lex("  x = 1\n").some((t) => t.includes("unexpected indent"))).toBe(true);
  });
});

describe("tokens", () => {
  it("lexes numbers, strings and operators", () => {
    expect(lex("a = 0x1F + 0b101 + 1_000 + 1.5e3 // 2 ** 3\n").slice(0, -2)).toEqual([
      "a", "=", "0x1F", "+", "0b101", "+", "1_000", "+", "1.5e3", "//", "2", "**", "3",
    ]);
    expect(lex(`s = "a\\"b" + 'c' + f"x{y}"\n`).slice(2, 7)).toEqual([`"a\\"b"`, "+", "'c'", "+", `f"x{y}"`]);
  });
});
