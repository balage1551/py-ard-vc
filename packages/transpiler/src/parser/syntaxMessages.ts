import type { Token } from "antlr4ng";
import { PySubsetLexer as L } from "../generated/PySubsetLexer.js";

/** What the parser was looking at, for turning ANTLR's messages into readable ones. */
export interface SyntaxErrorContext {
  /** ANTLR's message, e.g. "mismatched input '\n' expecting {'->', ':'}". */
  antlrMessage: string;
  offending: Token | null;
}

const UNSUPPORTED: Record<string, string> = {
  class: "classes are not supported by py-ard; use functions and module-level variables",
  try: "exceptions (try/except) are not supported by py-ard",
  except: "exceptions (try/except) are not supported by py-ard",
  finally: "exceptions (try/finally) are not supported by py-ard",
  raise: "exceptions (raise) are not supported by py-ard",
  with: "'with' is not supported by py-ard",
  as: "'as' is not supported by py-ard",
  lambda: "lambda is not supported by py-ard; define a function with def",
  yield: "generators (yield) are not supported by py-ard",
  async: "async is not supported by py-ard",
  await: "await is not supported by py-ard",
  del: "'del' is not supported by py-ard",
  assert: "'assert' is not supported by py-ard",
  nonlocal: "'nonlocal' is not supported by py-ard (no nested functions)",
  is: "'is' is not supported by py-ard; compare with == or != instead",
};

/** Turns an ANTLR syntax error into a message for someone who doesn't know the grammar. */
export function friendlySyntaxMessage({ antlrMessage: msg, offending: tok }: SyntaxErrorContext): string {
  const type = tok?.type;
  const text = tok?.text ?? "";
  const expected = expectedTokens(msg);

  // messages from the layout lexer (indentation) are already readable
  if (!tok && !msg.startsWith("token recognition error")) return msg;

  if (type === L.ERROR_CHAR) {
    if (text === '"' || text === "'") return "unterminated string: the closing quote is missing";
    return `unexpected character '${text}'`;
  }
  if (type === L.UNSUPPORTED_KEYWORD) return UNSUPPORTED[text] ?? `'${text}' is not supported by py-ard`;
  if (type === L.OPEN_BRACE) return "dicts and sets ({...}) are not supported by py-ard; use a list or separate variables";
  if (type === L.FOR && expected.has("']'")) return "list comprehensions are not supported by py-ard; use a for loop";
  if (type === L.COLON && expected.has("']'")) return "slicing (a[1:3]) is not supported by py-ard; index single elements";
  if (type === L.COMMA && expected.has("NEWLINE")) {
    return "tuples and multiple assignment (a, b = 1, 2) are not supported by py-ard; use one assignment per line";
  }
  if (type === L.INDENT) return "unexpected indentation";
  if (expected.has("INDENT")) return "expected an indented block after the line ending with ':'";
  if (type === L.ELSE || type === L.ELIF) return `'${text}' without a matching 'if' (check the indentation)`;
  if (expected.has("':'") && (type === L.NEWLINE || type === L.EOF)) return "missing ':' at the end of the line";
  if (msg.startsWith("no viable alternative at input")) {
    const input = msg.slice("no viable alternative at input ".length);
    if (count(input, "(") > count(input, ")")) return "'(' is never closed — a ')' is missing";
    if (count(input, "[") > count(input, "]")) return "'[' is never closed — a ']' is missing";
  }
  if (type === L.CLOSE_PAREN || type === L.CLOSE_BRACKET) return `unmatched '${text}'`;

  const what = `unexpected ${describe(tok)}`;
  const names = [...new Set([...expected].map(describeExpected))].filter((n) => n !== "");
  return names.length > 0 && names.length <= 4 ? `${what}; expected ${joinOr(names)}` : what;
}

function expectedTokens(msg: string): Set<string> {
  const m = /expecting (\{.*\}|\S+)$/.exec(msg);
  if (!m) {
    const missing = /^missing (\S+) at /.exec(msg);
    return new Set(missing ? [missing[1]] : []);
  }
  const body = m[1].startsWith("{") ? m[1].slice(1, -1) : m[1];
  return new Set(body.split(", ").map((s) => s.trim()));
}

function describe(tok: Token | null): string {
  if (!tok) return "input";
  switch (tok.type) {
    case L.NEWLINE:
      return "end of line";
    case L.EOF:
      return "end of file";
    case L.INDENT:
      return "indentation";
    case L.DEDENT:
      return "end of block";
    case L.STRING:
      return "string";
    case L.NAME:
      return `name '${tok.text}'`;
    case L.DEC_INTEGER:
    case L.HEX_INTEGER:
    case L.BIN_INTEGER:
    case L.FLOAT_NUMBER:
      return `number ${tok.text}`;
    default:
      return `'${tok.text}'`;
  }
}

function describeExpected(name: string): string {
  switch (name) {
    case "NEWLINE":
    case "';'":
      return "end of line";
    case "<EOF>":
      return "end of file";
    case "STRING":
      return "a string";
    case "NAME":
      return "a name";
    case "DEC_INTEGER":
    case "HEX_INTEGER":
    case "BIN_INTEGER":
    case "FLOAT_NUMBER":
      return "a number";
    case "INDENT":
      return "an indented block";
    case "DEDENT":
      return "";
    default:
      return name;
  }
}

function joinOr(items: string[]): string {
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}
