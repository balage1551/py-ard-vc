/** Python string literal handling and C++ string literal encoding. */

export interface StringToken {
  /** Raw body between the quotes, escapes not yet processed. */
  body: string;
  isF: boolean;
}

/** Splits a STRING token's text (`f"..."`, `'...'`, `"""..."""`) into prefix flag and raw body. */
export function splitStringToken(text: string): StringToken {
  let isF = false;
  if (text[0] === "f" || text[0] === "F") {
    isF = true;
    text = text.slice(1);
  }
  const triple = text.startsWith('"""') || text.startsWith("'''");
  const q = triple ? 3 : 1;
  return { body: text.slice(q, text.length - q), isF };
}

/** Processes Python escape sequences. Unknown escapes are kept verbatim, as Python does. */
export function decodeEscapes(body: string): string {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\" || i + 1 >= body.length) {
      out += ch;
      continue;
    }
    const n = body[++i];
    switch (n) {
      case "n": out += "\n"; break;
      case "t": out += "\t"; break;
      case "r": out += "\r"; break;
      case "0": out += "\0"; break;
      case "a": out += "\x07"; break;
      case "b": out += "\b"; break;
      case "f": out += "\f"; break;
      case "v": out += "\v"; break;
      case "\\": out += "\\"; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case "\n": break; // line continuation inside a string
      case "\r":
        if (body[i + 1] === "\n") i++;
        break;
      case "x": {
        const hex = body.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 2;
        } else {
          out += "\\x";
        }
        break;
      }
      default:
        out += "\\" + n;
    }
  }
  return out;
}

/**
 * Encodes a string as a C++ string literal (with quotes). Non-ASCII characters are written
 * as UTF-8 bytes in octal (octal escapes stop after 3 digits, unlike greedy \x escapes).
 */
export function cStringLiteral(value: string): string {
  let out = '"';
  for (const byte of new TextEncoder().encode(value)) {
    const ch = String.fromCharCode(byte);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (byte >= 0x20 && byte < 0x7f) out += ch;
    else out += "\\" + byte.toString(8).padStart(3, "0");
  }
  return out + '"';
}

/** A raw f-string segment: decoded literal text, or the source text of an embedded expression. */
export type RawFStringPart =
  | { kind: "text"; value: string }
  | { kind: "expr"; source: string; offset: number; spec?: string };

/**
 * Splits an f-string body into literal text and `{expression}` parts. `{{` and `}}` are literal braces.
 * Throws an Error with a user-facing message for unsupported or malformed parts.
 */
export function splitFString(body: string): RawFStringPart[] {
  const parts: RawFStringPart[] = [];
  let text = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "{" && body[i + 1] === "{") {
      text += "{";
      i += 2;
    } else if (ch === "}" && body[i + 1] === "}") {
      text += "}";
      i += 2;
    } else if (ch === "}") {
      throw new Error("single '}' is not allowed in an f-string (use '}}')");
    } else if (ch === "{") {
      const start = i + 1;
      let depth = 0;
      let j = start;
      let specStart = -1;
      for (; j < body.length; j++) {
        const c = body[j];
        if (specStart >= 0) {
          if (c === "}") break;
          if (c === "{") throw new Error("nested {…} in an f-string format spec is not supported");
          continue;
        }
        if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || (c === "}" && depth > 0)) depth--;
        else if (c === "}" && depth === 0) break;
        else if (c === "'" || c === '"') throw new Error("string literals inside f-string expressions are not supported");
        else if (c === "!" && depth === 0 && body[j + 1] !== "=") throw new Error("f-string conversions ({x!r}, {x!s}) are not supported");
        else if (c === ":" && depth === 0) specStart = j + 1;
      }
      if (j >= body.length) throw new Error("unterminated '{' in f-string");
      const source = body.slice(start, specStart >= 0 ? specStart - 1 : j);
      if (source.trim() === "") throw new Error("empty expression in f-string");
      if (text) parts.push({ kind: "text", value: decodeEscapes(text) });
      text = "";
      parts.push({ kind: "expr", source, offset: start, ...(specStart >= 0 ? { spec: body.slice(specStart, j) } : {}) });
      i = j + 1;
    } else {
      text += ch;
      i++;
    }
  }
  if (text) parts.push({ kind: "text", value: decodeEscapes(text) });
  return parts;
}
