/**
 * Generates Pylance stubs (.pyi) from Arduino library headers (.h), so `lcd.` completes LiquidCrystal's methods.
 *
 * This is a heuristic C++ header reader, not a C++ parser: it understands what Arduino library headers
 * typically contain — classes/structs with public methods, constructors, fields, nested enums and
 * `typedef struct {…} Name;`, top-level functions, `#define NAME number`, enums and `extern Type object;`.
 * Anything it does not understand is skipped. No vscode import — unit-tested.
 */

export interface StubOptions {
  /** Python module name = header file name without .h (`from LiquidCrystal import …`). */
  module: string;
  /** Shown in the generated header comment, e.g. "LiquidCrystal 1.0.7". */
  source?: string;
  /** Class names that exist in the core stubs (__builtins__.pyi) and may be used as base classes. */
  builtinClasses?: Set<string>;
}

interface Param {
  name: string;
  type: string; // C++ type
  optional: boolean;
}

interface Method {
  name: string;
  returns: string; // C++ type
  params: Param[];
  isStatic: boolean;
}

interface ClassInfo {
  name: string;
  bases: string[];
  methods: Method[];
  ctors: Param[][];
  fields: { name: string; type: string; array: boolean }[];
  constants: string[];
  nested: ClassInfo[];
}

interface HeaderInfo {
  classes: ClassInfo[];
  functions: Method[];
  constants: string[];
  /** Function-like macros: #define makeKeymap(x) ((char*)x) */
  macros: string[];
  objects: { name: string; type: string }[];
}

/** Classes defined in the core stub typings/Arduino.pyi (library stubs import them). */
const DEFAULT_BUILTINS = new Set(["Print", "Stream", "HardwareSerial"]);

/** Header text → .pyi text. */
export function headerToStub(header: string, options: StubOptions): string {
  const info = readHeader(header);
  return renderStub(info, options);
}

// ================================================================ reading

export function readHeader(text: string): HeaderInfo {
  const defines = [...text.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)[ \t]+([^\r\n]*)$/gm)]
    .filter((m) => isSimpleValue(stripComments(m[2]).trim()))
    .map((m) => m[1]);
  const macros = [...text.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)\(/gm)].map((m) => m[1]).filter((n) => !n.startsWith("_"));
  const code = stripPreprocessor(stripComments(text));
  const info: HeaderInfo = { classes: [], functions: [], constants: [...defines], macros: [...new Set(macros)], objects: [] };
  readScope(code, info, undefined);
  return info;
}

function isSimpleValue(v: string): boolean {
  // numbers, simple expressions of numbers/names, char/string literals: things a sketch can use as a value
  return v !== "" && !/[{};]/.test(v) && !/^\w+\s*\(/.test(v.replace(/^\(+/, "")) && !/\b(do|while|if|return)\b/.test(v);
}

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, "");
}

function stripPreprocessor(s: string): string {
  // drop directives incl. backslash-continued lines
  return s.replace(/^[ \t]*#(?:[^\n]*\\\r?\n)*[^\n]*/gm, "");
}

/**
 * Reads declarations in a scope (file, namespace/extern block, or class body). `cls` is the class
 * being read, if any; its access level decides what is kept.
 */
function readScope(code: string, info: HeaderInfo, cls: ClassInfo | undefined, defaultPublic = true): void {
  let access = defaultPublic;
  let i = 0;
  let stmt = "";
  while (i < code.length) {
    const ch = code[i];
    if (ch === "{") {
      const end = matchBrace(code, i);
      const body = code.slice(i + 1, end);
      const head = stmt.trim();
      i = end + 1;
      // what follows the block up to ';' (e.g. "} Uid;" or "} obj;")
      const tail = /^\s*([\w\s,*&[\]]*?)\s*;/.exec(code.slice(i));
      const nestedType = /^(?:typedef\s+)?(class|struct|union)\s*([A-Za-z_]\w*)?\s*(?:final\s*)?(?::\s*([^{]+))?$/.exec(head);
      const enumHead = /^(?:typedef\s+)?enum(?:\s+class|\s+struct)?\s*([A-Za-z_]\w*)?\s*(?::\s*[\w\s]+)?$/.exec(head);
      if (nestedType) {
        const isTypedef = head.startsWith("typedef");
        const name = nestedType[2] ?? (isTypedef && tail ? tail[1].trim().split(/[\s,]+/)[0] : undefined);
        if (name && access) {
          const c: ClassInfo = { name, bases: parseBases(nestedType[3]), methods: [], ctors: [], fields: [], constants: [], nested: [] };
          readScope(body, info, c, nestedType[1] !== "class");
          if (cls) cls.nested.push(c);
          else info.classes.push(c);
        }
        if (tail) i += tail[0].length;
      } else if (enumHead) {
        if (access) {
          const names = body
            .split(",")
            .map((e) => e.trim().split(/[\s=]/)[0])
            .filter((n) => /^[A-Za-z_]\w*$/.test(n));
          (cls ? cls.constants : info.constants).push(...names);
        }
        if (tail) i += tail[0].length;
      } else if (/^(?:namespace\b.*|extern\s+"C"\s*)$/.test(head)) {
        readScope(body, info, cls, true);
      } else if (head.includes("(")) {
        // function with an inline body
        if (access) addDeclaration(head, info, cls);
      }
      stmt = "";
      continue;
    }
    if (ch === ";") {
      if (access) addDeclaration(stmt.trim(), info, cls);
      stmt = "";
      i++;
      continue;
    }
    if (ch === ":" && cls && code[i + 1] !== ":" && code[i - 1] !== ":") {
      const label = stmt.trim();
      if (/^(public|private|protected)$/.test(label)) {
        access = label === "public";
        stmt = "";
        i++;
        continue;
      }
    }
    if (ch === "(" ) {
      // keep parenthesised parameter lists intact (they may contain ':' in default values)
      const end = matchParen(code, i);
      stmt += code.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    stmt += ch;
    i++;
  }
}

function addDeclaration(decl: string, info: HeaderInfo, cls: ClassInfo | undefined): void {
  let d = decl.replace(/\s+/g, " ").trim();
  if (!d || /^(using|friend|typedef|template|static_assert|class|struct|enum|operator)\b/.test(d)) return;
  d = d.replace(/\b(virtual|inline|explicit|constexpr|__attribute__\s*\(\(.*?\)\))\s*/g, "").trim();

  const extern = /^extern\s+(.+)$/.exec(d);
  if (extern && !extern[1].includes("(")) {
    const m = /^(.*?)\s*\b([A-Za-z_]\w*)$/.exec(extern[1].trim());
    if (m && !cls) info.objects.push({ type: m[1].trim(), name: m[2] });
    return;
  }

  // method / function: <returns> <name>(<params>) [const] [override] [= 0 | = default]
  const fn = /^(.*?)\b(~?[A-Za-z_]\w*)\s*\((.*)\)\s*(?:const\s*)?(?:override\s*)?(?:noexcept\s*)?(?:=\s*\w+)?(?:\s*:.*)?$/.exec(d);
  if (fn) {
    const prefix = fn[1].trim();
    const name = fn[2];
    if (name.startsWith("~") || name.startsWith("operator") || /\boperator\b/.test(prefix)) return;
    const isStatic = /\bstatic\b/.test(prefix);
    const returns = prefix.replace(/\bstatic\b/, "").trim();
    const params = parseParams(fn[3]);
    if (!params) return;
    if (cls && name === cls.name) {
      if (returns === "") cls.ctors.push(params);
    } else if (returns !== "" && returns !== "return") {
      (cls ? cls.methods : info.functions).push({ name, returns, params, isStatic });
    }
    return;
  }

  // field(s) / constants: [static] [const] <type> name [= v] [, name2 …]
  if (!cls) {
    const c = /^(?:static\s+)?const(?:expr)?\s+[\w\s:<>*&]+?\b([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*=/.exec(d);
    if (c) info.constants.push(c[1]);
    return;
  }
  const field = /^(?:static\s+)?(?:const\s+)?([\w:<>]+(?:\s+[\w:<>]+)*?[\s*&]+)([A-Za-z_]\w*(?:\s*\[[^\]]*\])?(?:\s*,\s*\**[A-Za-z_]\w*(?:\s*\[[^\]]*\])?)*)\s*(?:=.*)?$/.exec(d);
  if (field) {
    const type = field[1].trim();
    for (const part of field[2].split(",")) {
      const m = /^\s*\**([A-Za-z_]\w*)\s*(\[[^\]]*\])?/.exec(part);
      if (m) cls.fields.push({ name: m[1], type, array: !!m[2] || type.endsWith("*") });
    }
  }
}

function parseParams(text: string): Param[] | undefined {
  const t = text.trim();
  if (t === "" || t === "void") return [];
  if (t.includes("...")) return undefined; // varargs: skip
  const parts = splitTopLevel(t, ",");
  return parts.map((p, i) => {
    let s = p.trim();
    let optional = false;
    const eq = topLevelIndex(s, "=");
    if (eq >= 0) {
      optional = true;
      s = s.slice(0, eq).trim();
    }
    // function-pointer parameter: void (*callback)(int)
    const fp = /\(\s*\*\s*([A-Za-z_]\w*)\s*\)/.exec(s);
    if (fp) return { name: fp[1], type: "void*", optional };
    let array = false;
    s = s.replace(/\s*\[[^\]]*\]\s*$/, () => {
      array = true;
      return "";
    });
    const m = /^(.*?[\s*&])([A-Za-z_]\w*)$/.exec(s);
    const isTypeOnly = !m || TYPE_WORDS.has(m[2]) || /^(const|unsigned|signed)$/.test(m[1].trim());
    const type = (isTypeOnly ? s : m![1]).trim() + (array ? "*" : "");
    const name = isTypeOnly ? `arg${i}` : m![2];
    return { name, type, optional };
  });
}

const TYPE_WORDS = new Set([
  "int", "char", "short", "long", "float", "double", "bool", "boolean", "byte", "word", "void", "unsigned", "signed",
  "uint8_t", "int8_t", "uint16_t", "int16_t", "uint32_t", "int32_t", "uint64_t", "int64_t", "size_t", "String",
]);

function parseBases(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(",")
    .map((b) => b.replace(/\b(public|protected|private|virtual)\b/g, "").trim())
    .filter((b) => /^[A-Za-z_][\w:]*$/.test(b));
}

function matchBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return s.length - 1;
}

function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
    else if ((s[i] === ";" || s[i] === "{") && depth > 0) return i - 1; // unbalanced: give up at statement end
  }
  return s.length - 1;
}

function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if ("(<[".includes(ch)) depth++;
    else if (")>]".includes(ch)) depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function topLevelIndex(s: string, ch: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if ("(<[".includes(s[i])) depth++;
    else if (")>]".includes(s[i])) depth--;
    else if (s[i] === ch && depth === 0) return i;
  }
  return -1;
}

// ================================================================ types

const INT_TYPES = /^(?:unsigned|signed|short|long|int|char16_t|byte|word|uint\d+_t|int\d+_t|size_t|ssize_t|uintptr_t|unsigned\s+(?:int|long|short|char)|long\s+(?:long|int)|unsigned\s+long\s+long)$/;

/** C++ type → Python type for the stub. `classes` are names that exist in the stub. */
export function pyType(cpp: string, classes: Set<string>): string {
  let t = cpp.replace(/\b(const|volatile|struct|class|enum|static|inline|register|mutable)\b/g, "").replace(/\s+/g, " ").trim();
  const isRef = t.endsWith("&");
  t = t.replace(/&+$/, "").trim();
  if (/\bchar\s*\*$/.test(t) || /__FlashStringHelper\s*\*$/.test(t)) return "str";
  if (t.endsWith("*")) return "Any"; // pointers and arrays: byref(x), arrays, buffers
  if (t === "void") return "None";
  if (t === "bool" || t === "boolean") return "bool";
  if (t === "float" || t === "double") return "float";
  if (t === "char" || t === "String") return "str";
  if (INT_TYPES.test(t) || t === "unsigned char") return "int";
  void isRef;
  if (classes.has(t)) return t.replace(/::/g, "."); // Outer::Inner → Outer.Inner (nested class)
  const simple = t.split("::").pop()!;
  if (classes.has(simple)) return simple; // namespace::Class → Class
  return "Any";
}

// ================================================================ rendering

const PY_KEYWORDS = new Set([
  "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif",
  "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or",
  "pass", "raise", "return", "try", "while", "with", "yield", "print", "exec",
]);

function pyName(n: string): string {
  return PY_KEYWORDS.has(n) && n !== "print" ? `${n}_` : n;
}

function renderStub(info: HeaderInfo, options: StubOptions): string {
  const builtins = options.builtinClasses ?? DEFAULT_BUILTINS;
  const classes = new Set<string>([...builtins]);
  const collect = (c: ClassInfo, prefix: string) => {
    classes.add(c.name);
    if (prefix) classes.add(`${prefix}::${c.name}`);
    c.nested.forEach((n) => collect(n, prefix ? `${prefix}::${c.name}` : c.name));
  };
  info.classes.forEach((c) => collect(c, ""));

  const out: string[] = [
    `# Pylance stub generated by py-ard from ${options.module}.h${options.source ? ` (${options.source})` : ""}.`,
    `# Regenerate with "py-ard: Add Arduino API Stubs for Pylance". py-ard itself does not read this file.`,
    "# pyright: reportIncompatibleMethodOverride=false, reportInconsistentOverload=false",
    "from typing import Any, overload",
    `from Arduino import ${[...builtins].sort().join(", ")}`,
    "",
  ];

  const macros = info.macros.filter((m) => !classes.has(m));
  if (macros.length) {
    out.push(...macros.map((m) => `def ${m}(*args: Any) -> Any: ...`), "");
  }

  const consts = [...new Set(info.constants)].filter((c) => !classes.has(c));
  if (consts.length) {
    out.push(...consts.map((c) => `${c}: int`), "");
  }

  for (const c of info.classes) out.push(...renderClass(c, classes, builtins, ""), "");

  const fnGroups = groupBy(info.functions, (f) => f.name);
  for (const [name, fns] of fnGroups) out.push(...renderOverloads(name, fns, classes, "", false), "");

  for (const o of info.objects) {
    out.push(`${o.name}: ${pyType(o.type, classes)}`);
    // `import Wire` + `Wire.begin()`: the module is named like the object, so expose its methods as functions
    if (o.name === options.module) {
      const cls = info.classes.find((c) => c.name === o.type.trim());
      if (cls) {
        for (const [name, ms] of groupBy(allMethods(cls, info.classes), (m) => m.name)) {
          out.push(...renderOverloads(name, ms, classes, "", false));
        }
      }
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

function allMethods(c: ClassInfo, all: ClassInfo[]): Method[] {
  const own = [...c.methods];
  for (const b of c.bases) {
    const base = all.find((x) => x.name === b);
    if (base) own.push(...allMethods(base, all));
  }
  return own;
}

function renderClass(c: ClassInfo, classes: Set<string>, builtins: Set<string>, indent: string): string[] {
  const bases = c.bases.map((b) => b.split("::").pop()!).filter((b) => classes.has(b));
  const out = [`${indent}class ${c.name}${bases.length ? `(${bases.join(", ")})` : ""}:`];
  const inner = indent + "    ";
  const body: string[] = [];
  for (const n of c.nested) body.push(...renderClass(n, classes, builtins, inner));
  for (const k of [...new Set(c.constants)]) body.push(`${inner}${k}: int`);
  const seenFields = new Set<string>();
  for (const f of c.fields) {
    if (seenFields.has(f.name) || f.name.startsWith("_")) continue;
    seenFields.add(f.name);
    body.push(`${inner}${pyName(f.name)}: ${f.array ? "list[" + elementType(f.type, classes) + "]" : pyType(f.type, classes)}`);
  }
  if (c.ctors.length) {
    body.push(...renderOverloads("__init__", c.ctors.map((params) => ({ name: "__init__", returns: "void", params, isStatic: false })), classes, inner, true));
  }
  for (const [name, ms] of groupBy(c.methods, (m) => m.name)) {
    if (name.startsWith("_")) continue;
    body.push(...renderOverloads(name, ms, classes, inner, true));
  }
  if (body.length === 0) body.push(`${inner}...`);
  return [...out, ...body];
}

function elementType(type: string, classes: Set<string>): string {
  const t = pyType(type.replace(/\*+\s*$/, "").trim(), classes);
  return t === "Any" ? "int" : t;
}

function renderOverloads(name: string, fns: Method[], classes: Set<string>, indent: string, method: boolean): string[] {
  const sigs = [
    ...new Map(
      fns.map((f) => {
        const self = method && !f.isStatic ? ["self"] : [];
        const params = [...self, ...f.params.map((p) => `${pyName(p.name)}: ${pyType(p.type, classes)}${p.optional ? " = ..." : ""}`)];
        const ret = f.name === "__init__" ? "None" : pyType(f.returns, classes);
        const sig = `def ${pyName(name)}(${dedupeNames(params).join(", ")}) -> ${ret}: ...`;
        // overloads that differ only in parameter names (write(uint8_t) / write(uint8_t n)) are the same in Python
        const typesOnly = `${f.isStatic}|${params.map((p) => p.replace(/^[^:]*:\s*/, "")).join(",")}|${ret}`;
        return [typesOnly, { sig, isStatic: f.isStatic }] as const;
      }),
    ).values(),
  ];
  const out: string[] = [];
  for (const s of sigs) {
    if (method && s.isStatic) out.push(`${indent}@staticmethod`);
    if (sigs.length > 1) out.push(`${indent}@overload`);
    out.push(`${indent}${s.sig}`);
  }
  return out;
}

function dedupeNames(params: string[]): string[] {
  const seen = new Map<string, number>();
  return params.map((p) => {
    const name = p.split(":")[0];
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? p.replace(name, `${name}${n}`) : p;
  });
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return m;
}
