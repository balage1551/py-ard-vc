import type { Expr, Loc, Module, Stmt, TypeAnn } from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";
import type { SourceComment } from "./parser/PySubsetLexerBase.js";
import { cStringLiteral } from "./strings.js";
import {
  ARDUINO_RETURN_TYPES, AUTO, BOOL, FLOAT, INT, LONG, STRING, ULONG, VOID,
  arithmetic, declare, elementOf, isAuto, isFloating, isInteger, isString, typeFromAnnotation, unify,
  type CType,
} from "./types.js";

export interface EmitOptions {
  /** File name written into `#line` directives, relative to the generated .ino (e.g. "Blink.py"). */
  lineFile: string;
  /** Name shown in the header comment. */
  sourceName: string;
  /** Python module → C++ header, for libraries whose header differs from the module name. */
  headerOverrides?: Record<string, string>;
  /** Emit `#line` directives (default true). */
  lineDirectives?: boolean;
  /**
   * Baud rate for the `Serial.begin()` inserted at the start of setup() when the sketch uses print()
   * but never calls Serial.begin (default 9600). 0 disables the insertion.
   */
  serialBaud?: number;
  /** `#` comments to carry into the C++ (source order). */
  comments?: SourceComment[];
  /** Lines on which a token starts (ascending); needed to place comments at the end of a block. */
  codeLines?: number[];
}

// C operator precedence (higher binds tighter).
const PREC = { primary: 16, unary: 15, mul: 13, add: 12, shift: 11, rel: 10, eq: 9, band: 8, bxor: 7, bor: 6, land: 5, lor: 4, cond: 3 } as const;

interface CExpr {
  c: string;
  p: number;
  t: CType;
  /** A string literal (still a `const char*` in C++). */
  literal?: boolean;
}

interface GlobalVar {
  name: string;
  stmt: Stmt & { kind: "Assign" | "AnnAssign" };
  value?: Expr;
  type: CType;
  isConst: boolean;
}

interface FuncInfo {
  name: string;
  def: Stmt & { kind: "FunctionDef" };
  params: { name: string; type: CType; default?: Expr }[];
  ret: CType;
  retAnnotated: boolean;
}

interface LocalVar {
  type: CType;
  declared: boolean;
  /** Declared where first assigned (top level of the function body). */
  inlineAt?: Stmt;
  /** Only ever assigned as a for-loop target: declared in the for header. */
  forOnly: boolean;
  /** Declared at the top of the function (first assigned inside a block). */
  hoisted?: { firstLoc: Loc; annotated: boolean };
}

interface FnState {
  info: FuncInfo;
  locals: Map<string, LocalVar>;
  globals: Set<string>;
  returnTypes: CType[];
}

interface OutLine {
  text: string;
  pyLine?: number;
}

const CPP_KEYWORDS = new Set(
  ("alignas alignof asm auto bool case catch char char16_t char32_t class const constexpr const_cast decltype default delete do " +
    "double dynamic_cast enum explicit export extern false float friend goto inline int long mutable namespace new noexcept nullptr " +
    "operator private protected public register reinterpret_cast short signed sizeof static static_assert static_cast struct switch " +
    "template this thread_local throw true typedef typeid typename union unsigned using virtual void volatile wchar_t setup loop main").split(" "),
);
const RESERVED_DECL_NAMES = new Set([...CPP_KEYWORDS].filter((k) => k !== "setup" && k !== "loop"));

const ARITH_BUILTINS = new Set(["abs", "min", "max", "constrain"]);

/** Type names usable as casts: byte(x) → (byte)x. (int/float/bool/str have Python semantics, handled separately.) */
const CAST_TYPES: Record<string, string> = {
  byte: "byte",
  word: "word",
  long: "long",
  ulong: "unsigned long",
  uint: "unsigned int",
  char: "char",
  double: "double",
  uint8_t: "uint8_t",
  int8_t: "int8_t",
  uint16_t: "uint16_t",
  int16_t: "int16_t",
  uint32_t: "uint32_t",
  int32_t: "int32_t",
};

/** Return types of Serial (Serial1, …) methods. */
const SERIAL_RETURN_TYPES: Record<string, CType> = {
  available: INT,
  read: INT,
  peek: INT,
  availableForWrite: INT,
  parseInt: LONG,
  parseFloat: FLOAT,
  readString: STRING,
  readStringUntil: STRING,
  find: BOOL,
  findUntil: BOOL,
};

/** Arduino macros that assign to their first argument. */
const MUTATING_MACROS = new Set(["bitSet", "bitClear", "bitWrite"]);

/** Arduino core constants: integer-valued, usable as `const` initialisers (`sensorPin = A0`). */
const ARDUINO_CONSTANTS = new Set([
  "HIGH", "LOW", "INPUT", "OUTPUT", "INPUT_PULLUP", "LED_BUILTIN",
  "A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7",
  "LSBFIRST", "MSBFIRST", "CHANGE", "FALLING", "RISING",
]);

/** Emits C++ for a module. Returns undefined when errors were reported. */
export function emitModule(mod: Module, options: EmitOptions, diagnostics: Diagnostic[]): string | undefined {
  return new Emitter(options, diagnostics).run(mod);
}

class Emitter {
  private includes: string[] = [];
  private imported = new Set<string>();
  private globals = new Map<string, GlobalVar>();
  private funcs = new Map<string, FuncInfo>();
  private mutated = new Set<string>();
  private out: OutLine[] = [];
  private indent = 0;
  private fn: FnState | undefined;
  private diags: Diagnostic[];
  private needsSerialBegin = false;
  private readonly comments: SourceComment[];
  private commentDone: boolean[];
  /** Last source line written to `out` (statement or comment): decides where blank lines go. */
  private srcLine = 0;
  /** Source lines holding code or a comment (undefined: unknown, every skipped line counts as blank). */
  private readonly nonBlank: Set<number> | undefined;

  constructor(private readonly options: EmitOptions, private readonly realDiags: Diagnostic[]) {
    this.diags = realDiags;
    this.comments = options.comments ?? [];
    this.commentDone = this.comments.map(() => false);
    if (options.codeLines) this.nonBlank = new Set([...options.codeLines, ...this.comments.map((c) => c.line)]);
  }

  run(mod: Module): string | undefined {
    const errorsBefore = this.errorCount();
    const globalStmts: GlobalVar["stmt"][] = [];
    const defs: FuncInfo["def"][] = [];

    for (const s of mod.body) {
      switch (s.kind) {
        case "Import":
          for (const m of s.modules) this.addImport(m, m.split(".").pop()!);
          break;
        case "FromImport":
          this.addImport(s.module);
          for (const n of s.names) this.imported.add(n);
          break;
        case "Assign":
          if (s.target.kind !== "Name") this.error(s.loc, "only simple names can be defined at module level");
          else globalStmts.push(s);
          break;
        case "AnnAssign":
          globalStmts.push(s);
          break;
        case "FunctionDef":
          defs.push(s);
          break;
        case "Pass":
          break;
        default:
          if (s.kind === "ExprStmt" && s.expr.kind === "Str") break; // docstring
          this.error(s.loc, "only imports, variable definitions and functions are allowed at module level; put code in setup() or loop()");
      }
    }

    this.collectMutations(defs, new Set(globalStmts.map((g) => this.targetName(g))));
    this.needsSerialBegin = (this.options.serialBaud ?? 9600) > 0 && usesPrintWithoutBegin(defs);
    for (const d of defs) this.collectSignature(d);
    for (const g of globalStmts) this.collectGlobal(g);

    // Infer missing return types with silent dry runs (twice, so functions can depend on each other).
    for (let round = 0; round < 2; round++) {
      for (const f of this.funcs.values()) {
        if (!f.retAnnotated) this.silently(() => (f.ret = this.inferReturn(f)));
      }
    }
    // Global initialisers may call those functions: retype them now (this time reporting errors).
    for (const g of this.globals.values()) {
      g.type = this.declType(g.stmt.kind === "AnnAssign" ? g.stmt.annotation : undefined, g.value, g.stmt.loc);
    }

    if (!this.funcs.has("setup")) this.error({ line: 1, column: 0, length: 1 }, "missing 'def setup():'");
    if (!this.funcs.has("loop")) this.error({ line: 1, column: 0, length: 1 }, "missing 'def loop():'");

    // ---- emit: globals (source order), then functions (source order).
    // Module-level comments go with the item that follows them in the source (imports emit nothing,
    // so a file's leading comments land before the first global or function).
    const items = [...globalStmts, ...defs].sort((a, b) => a.loc.line - b.loc.line);
    const regionStart = new Map<Stmt, number>(items.map((s, i) => [s, i > 0 ? endLine(items[i - 1]) : 0]));
    for (const g of globalStmts) {
      this.flushComments(g.loc.line, regionStart.get(g)!, 0);
      if (this.gapBefore(g.loc.line)) this.blank();
      this.emitGlobal(this.globals.get(this.targetName(g))!);
      this.flushStatementComments(g);
    }
    for (const d of defs) {
      this.blank();
      this.flushComments(d.loc.line, regionStart.get(d)!, 0);
      if (this.gapBefore(d.loc.line)) this.blank();
      this.emitFunction(this.funcs.get(d.name)!);
    }
    this.flushComments(Infinity); // whatever is left: comments after the last item

    if (this.errorCount() > errorsBefore) return undefined;
    return this.render();
  }

  // ================================================================ collection

  private addImport(module: string, importedName?: string): void {
    const header = this.options.headerOverrides?.[module] ?? `${module.replace(/\./g, "/")}.h`;
    if (!this.includes.includes(header)) this.includes.push(header);
    if (importedName) this.imported.add(importedName);
  }

  private targetName(g: GlobalVar["stmt"]): string {
    return g.kind === "AnnAssign" ? g.target : (g.target as Expr & { kind: "Name" }).id;
  }

  /** Globals assigned inside functions (via `global`) or whose elements are assigned are not const. */
  private collectMutations(defs: FuncInfo["def"][], globalNames: Set<string>): void {
    for (const d of defs) {
      const declaredGlobal = new Set<string>();
      const assignedLocal = new Set<string>();
      walkStmts(d.body, (s) => {
        if (s.kind === "Global") s.names.forEach((n) => declaredGlobal.add(n));
      });
      walkStmts(d.body, (s) => {
        const target = s.kind === "Assign" || s.kind === "AugAssign" ? s.target : undefined;
        const name = s.kind === "AnnAssign" ? s.target : s.kind === "For" ? s.target : target?.kind === "Name" ? target.id : undefined;
        if (name !== undefined && !declaredGlobal.has(name)) assignedLocal.add(name);
        if (name !== undefined && declaredGlobal.has(name)) this.mutated.add(name);
        // a[i] = v / a[i] += v mutates the array a (unless a is a local)
        let base = target;
        while (base && (base.kind === "Subscript" || base.kind === "Attribute")) base = base.value;
        if (base?.kind === "Name" && target !== base && !assignedLocal.has(base.id)) this.mutated.add(base.id);
        // bitSet(x, n) & co. are C macros that assign to their first argument; byref(x) lets C++ code write to x
        forEachCall(s, (call) => {
          if (call.func.kind !== "Name" || !(MUTATING_MACROS.has(call.func.id) || call.func.id === "byref")) return;
          let arg = call.args[0];
          while (arg && (arg.kind === "Subscript" || arg.kind === "Attribute")) arg = arg.value;
          if (arg?.kind === "Name") this.mutated.add(arg.id);
        });
      });
      for (const n of declaredGlobal) {
        if (!globalNames.has(n)) {
          const g = findStmt(d.body, (s) => s.kind === "Global" && s.names.includes(n))!;
          this.error(g.loc, `global '${n}' must also be defined at module level (e.g. ${n} = 0)`);
        }
      }
    }
  }

  private collectSignature(d: FuncInfo["def"]): void {
    if (this.funcs.has(d.name)) {
      this.error(d.loc, `function '${d.name}' is defined twice`);
      return;
    }
    this.checkDeclName(d.name, d.loc, ["setup", "loop"]);
    const params: FuncInfo["params"] = [];
    for (const p of d.params) {
      this.checkDeclName(p.name, p.loc);
      let type = AUTO;
      if (!p.annotation) this.error(p.loc, `parameter '${p.name}' needs a type annotation, e.g. ${p.name}: int`);
      else type = this.annotationType(p.annotation);
      if (type.array) this.error(p.loc, "array parameters are not supported yet");
      params.push({ name: p.name, type, default: p.default });
    }
    let ret = VOID;
    if (d.returns) ret = this.annotationType(d.returns);
    if ((d.name === "setup" || d.name === "loop") && (params.length > 0 || (d.returns && ret.base !== "void"))) {
      this.error(d.loc, `${d.name}() must take no parameters and return nothing`);
    }
    this.funcs.set(d.name, { name: d.name, def: d, params, ret, retAnnotated: d.returns !== undefined });
  }

  private collectGlobal(s: GlobalVar["stmt"]): void {
    const name = this.targetName(s);
    if (this.globals.has(name)) {
      this.error(s.loc, `'${name}' is already defined; module-level code runs only once — reassign it inside a function`);
      return;
    }
    if (this.funcs.has(name)) this.error(s.loc, `'${name}' is also a function name`);
    this.checkDeclName(name, s.loc);
    const value = s.value;
    const type = this.silently(() => this.declType(s.kind === "AnnAssign" ? s.annotation : undefined, value, s.loc));
    // Arrays stay mutable: library functions take plain pointers (Keypad(…, byte* rowPins, …)).
    const isConst = !this.mutated.has(name) && value !== undefined && isLiteralInit(value) && !type.object && !type.volatile && !type.array;
    this.globals.set(name, { name, stmt: s, value, type, isConst });
  }

  /** Type of a declaration from its annotation and/or initial value. */
  private declType(ann: TypeAnn | undefined, value: Expr | undefined, loc: Loc): CType {
    if (ann) {
      const t = this.annotationType(ann);
      if (t.base === "void") this.error(loc, "a variable cannot have type None");
      if (t.array && value?.kind !== "List") this.error(loc, "an array needs a list initialiser, e.g. buf: list[int] = [0, 0, 0]");
      return t;
    }
    if (!value) return AUTO;
    const cls = this.constructedClass(value);
    if (cls) return { base: cls, object: true };
    if (value.kind === "List") {
      if (value.elts.length === 0) {
        this.error(value.loc, "empty lists are not supported; arrays have a fixed size (e.g. [0, 0, 0])");
        return { base: "int", array: true };
      }
      let t: CType | undefined = this.expr(value.elts[0]).t;
      for (const e of value.elts.slice(1)) t = t && unify(t, this.expr(e).t);
      if (!t) this.error(value.loc, "list elements must all have the same type");
      t = t ?? AUTO;
      if (isAuto(t)) this.error(value.loc, "cannot infer the element type of this list; annotate it, e.g. x: list[int] = [...]");
      return { base: isString(t) ? "String" : t.base, array: true };
    }
    const e = this.expr(value);
    if (e.t.base === "void") this.error(value.loc, "this expression has no value");
    return e.literal ? STRING : e.t;
  }

  /** `LiquidCrystal(…)` → "LiquidCrystal"; `MFRC522.MIFARE_Key()` → "MFRC522::MIFARE_Key" (nested type). */
  private constructedClass(value: Expr): string | undefined {
    if (value.kind !== "Call") return undefined;
    const scoped = this.scopedName(value.func);
    if (scoped) return scoped;
    if (value.func.kind === "Name" && this.imported.has(value.func.id)) return value.func.id;
    return undefined;
  }

  /**
   * `Lib.Member` where Lib is an imported name and Member starts with a capital letter is a nested
   * type or static constant in C++: `MFRC522.MIFARE_Key` → `MFRC522::MIFARE_Key`.
   */
  private scopedName(e: Expr): string | undefined {
    if (e.kind !== "Attribute" || !/^[A-Z]/.test(e.attr)) return undefined;
    if (e.value.kind === "Name" && this.imported.has(e.value.id) && !this.isUserName(e.value.id)) return `${e.value.id}::${e.attr}`;
    const inner = this.scopedName(e.value);
    return inner ? `${inner}::${e.attr}` : undefined;
  }

  private annotationType(ann: TypeAnn): CType {
    const r = typeFromAnnotation(ann);
    if ("error" in r) {
      this.error(ann.loc, r.error);
      return AUTO;
    }
    return r.type;
  }

  private inferReturn(f: FuncInfo): CType {
    this.withFunction(f, () => this.emitBody(f.def.body));
    const state = this.lastFnState!;
    const valued = state.returnTypes.filter((t) => t.base !== "void");
    if (valued.length === 0) return VOID;
    let t: CType | undefined = valued[0];
    for (const v of valued.slice(1)) t = t && unify(t, v);
    return t ?? AUTO;
  }

  // ================================================================ globals

  private emitGlobal(g: GlobalVar): void {
    const line = g.stmt.loc.line;
    const cls = g.value && this.constructedClass(g.value);
    if (cls && g.value?.kind === "Call") {
      this.line(this.objectDecl(cls, g.name, g.value), line);
      return;
    }
    const prefix = g.isConst ? "const " : "";
    if (!g.value) {
      this.line(`${declare(g.type, g.name)};`, line);
    } else if (g.value.kind === "List") {
      this.arrayDecl(`${prefix}${declare(g.type, g.name)}`, g.value, g.type, line);
    } else {
      this.line(`${prefix}${declare(g.type, g.name)} = ${this.expr(g.value).c};`, line);
    }
  }

  private objectDecl(cls: string, name: string, call: Expr & { kind: "Call" }): string {
    if (call.keywords.length) this.error(call.keywords[0].loc, "keyword arguments are not supported for constructors");
    // `Servo s;` — not `Servo s();`, which C++ parses as a function declaration.
    return call.args.length === 0 ? `${cls} ${name};` : `${cls} ${name}(${call.args.map((a) => this.expr(a).c).join(", ")});`;
  }

  /** `{1, 2, 3}`; for a char array, one-character strings become char literals (`'A'`). */
  private arrayInit(list: Expr & { kind: "List" }, type?: CType): string {
    return `{${this.arrayElements(list, type).join(", ")}}`;
  }

  private arrayElements(list: Expr & { kind: "List" }, type?: CType): string[] {
    const char = type?.base === "char";
    return list.elts.map((e) => (char && e.kind === "Str" && e.value.length === 1 ? charLiteral(e.value) : this.expr(e).c));
  }

  /**
   * `decl = {…};` for an array initialiser. A list written over several rows keeps its rows, so the
   * comments on them stay next to their elements (and each row maps to its Python line).
   */
  private arrayDecl(decl: string, list: Expr & { kind: "List" }, type: CType | undefined, line: number): void {
    const elements = this.arrayElements(list, type);
    const rows: { line: number; items: string[] }[] = [];
    list.elts.forEach((e, i) => {
      const row = rows.at(-1);
      if (row?.line === e.loc.line) row.items.push(elements[i]);
      else rows.push({ line: e.loc.line, items: [elements[i]] });
    });
    if (rows.length < 2) {
      this.line(`${decl} = {${elements.join(", ")}};`, line);
      return;
    }
    this.line(`${decl} = {`, line);
    this.indent++;
    let previous = line;
    rows.forEach((row, i) => {
      this.flushComments(row.line, previous); // full-line comments between rows
      this.line(row.items.join(", ") + (i < rows.length - 1 ? "," : ""), row.line);
      previous = row.line;
    });
    const end = list.loc.endLine ?? previous;
    this.flushComments(end, previous);
    this.indent--;
    this.line("};", end > previous ? end : undefined);
  }

  /**
   * Comments inside a statement written over several lines (other than its first line, whose trailing
   * comment `line()` already placed): emitted as full-line comments right after the statement.
   */
  private flushStatementComments(s: Stmt): void {
    if (s.kind === "If" || s.kind === "While" || s.kind === "For" || s.kind === "FunctionDef") return;
    if (s.loc.endLine) this.flushComments(s.loc.endLine + 1, s.loc.line);
  }

  // ================================================================ functions

  private lastFnState: FnState | undefined;

  private withFunction(f: FuncInfo, body: () => void): void {
    const state: FnState = { info: f, locals: new Map(), globals: new Set(), returnTypes: [] };
    this.fn = state;
    this.prepareLocals(state);
    try {
      // Dry run in source order to infer the types of hoisted locals from their first assignment.
      this.silently(() => this.emitBody(f.def.body));
      state.returnTypes = [];
      for (const [name, v] of state.locals) {
        if (!v.hoisted) {
          v.declared = false;
          v.type = AUTO;
        } else if (isAuto(v.type)) {
          this.error(v.hoisted.firstLoc, `cannot infer the type of '${name}' (first assigned inside a block); annotate it, e.g. ${name}: int = ...`);
        }
      }
      body();
    } finally {
      this.lastFnState = state;
      this.fn = undefined;
    }
  }

  private emitFunction(f: FuncInfo): void {
    if (!f.retAnnotated && isAuto(f.ret)) {
      this.error(f.def.loc, `cannot infer the return type of ${f.name}(); annotate it, e.g. def ${f.name}(...) -> int:`);
    }
    const params = f.params.map((p) => declare(p.type, p.name)).join(", ");
    this.line(`${f.ret.base} ${f.name}(${params}) {`, f.def.loc.line);
    this.indent++;
    this.withFunction(f, () => {
      this.emitHoisted();
      if (f.name === "setup" && this.needsSerialBegin) {
        this.line(`Serial.begin(${this.options.serialBaud ?? 9600}); // added by py-ard: print() needs it`);
      }
      this.emitBody(f.def.body);
      this.flushBlockEnd(f.def.body);
    });
    this.indent--;
    this.line("}");
  }

  /** Finds the function's locals (Python: any name assigned in the function, unless declared global). */
  private prepareLocals(state: FnState): void {
    const body = state.info.def.body;
    walkStmts(body, (s) => {
      if (s.kind === "Global") s.names.forEach((n) => state.globals.add(n));
      if (s.kind === "FunctionDef") this.error(s.loc, "nested functions are not supported");
      if (s.kind === "Import" || s.kind === "FromImport") this.error(s.loc, "imports must be at module level");
    });
    const params = new Set(state.info.params.map((p) => p.name));
    const seen = new Map<string, { first: Stmt; depth: number; forOnly: boolean; ann?: TypeAnn }>();
    walkStmts(body, (s, depth) => {
      let name: string | undefined;
      if (s.kind === "Assign" && s.target.kind === "Name") name = s.target.id;
      else if (s.kind === "AugAssign" && s.target.kind === "Name") name = s.target.id;
      else if (s.kind === "AnnAssign") name = s.target;
      else if (s.kind === "For") name = s.target;
      if (name === undefined || state.globals.has(name) || params.has(name)) return;
      const entry = seen.get(name);
      if (!entry) {
        seen.set(name, { first: s, depth, forOnly: s.kind === "For", ann: s.kind === "AnnAssign" ? s.annotation : undefined });
      } else {
        if (s.kind !== "For") entry.forOnly = false;
        if (s.kind === "AnnAssign") {
          if (entry.ann) this.error(s.loc, `'${name}' is annotated twice`);
          entry.ann = s.annotation;
        }
      }
    });
    const occurrences = collectOccurrences(body);
    const reported = new Set<string>();
    for (const [name, info] of seen) {
      const first = info.first;
      this.checkDeclName(name, first.kind === "For" ? first.targetLoc : first.loc);
      if (first.kind === "AugAssign") {
        const hint = this.globals.has(name) ? `; to change the global, add 'global ${name}' at the start of the function` : "";
        this.error(first.loc, `'${name}' is assigned with ${first.op} before it has a value${hint}`);
        state.locals.set(name, { type: AUTO, declared: false, forOnly: false });
        reported.add(name);
        continue;
      }
      const local: LocalVar = { type: AUTO, declared: false, forOnly: info.forOnly };
      if (info.forOnly) {
        // declared in the for header
      } else if ((first.kind === "Assign" || first.kind === "AnnAssign") && (info.depth === 0 || occurrences.onlyInBlockOf(name, first))) {
        // declared where first assigned: at function level, or in a block that contains every use
        local.inlineAt = first;
      } else {
        // first assigned inside a block: hoist the declaration to the top of the function
        local.type = info.ann ? this.annotationType(info.ann) : AUTO;
        local.hoisted = { firstLoc: first.loc, annotated: info.ann !== undefined };
      }
      state.locals.set(name, local);
    }
    this.checkReadBeforeAssignment(state, reported);
  }

  /**
   * Python raises UnboundLocalError when a local is read before it is assigned — typically a
   * forgotten `global`. Report the first such read (in evaluation order) of every local.
   */
  private checkReadBeforeAssignment(state: FnState, reported: Set<string>): void {
    const assigned = new Set<string>();
    const read = (e: Expr | undefined): void => {
      walkExprNames(e, (n) => {
        if (!state.locals.has(n.id) || assigned.has(n.id) || reported.has(n.id)) return;
        reported.add(n.id);
        const hint = this.globals.has(n.id)
          ? `; to use the global '${n.id}', add 'global ${n.id}' at the start of ${state.info.name}()`
          : "";
        this.error(n.loc, `'${n.id}' is used before it is assigned in ${state.info.name}()${hint}`);
      });
    };
    const assign = (target: Expr): void => {
      if (target.kind === "Name") assigned.add(target.id);
      else read(target);
    };
    const visit = (stmts: Stmt[]): void => {
      for (const s of stmts) {
        switch (s.kind) {
          case "Assign":
            read(s.value);
            assign(s.target);
            break;
          case "AnnAssign":
            read(s.value);
            if (s.value) assigned.add(s.target);
            break;
          case "AugAssign":
            read(s.target);
            read(s.value);
            break;
          case "ExprStmt":
            read(s.expr);
            break;
          case "Return":
            read(s.value);
            break;
          case "If":
            read(s.test);
            visit(s.body);
            visit(s.orelse);
            break;
          case "While":
            read(s.test);
            visit(s.body);
            break;
          case "For":
            read(s.iter);
            assigned.add(s.target);
            visit(s.body);
            break;
        }
      }
    };
    visit(state.info.def.body);
  }

  private emitHoisted(): void {
    for (const [name, v] of this.fn!.locals) {
      if (v.inlineAt || v.forOnly) continue;
      v.declared = true;
      const t = v.type;
      const init = t.array || t.object ? "" : isString(t) ? "" : t.base === "bool" ? " = false" : " = 0";
      this.line(`${declare(t, name)}${init};`);
    }
  }

  // ================================================================ statements

  private emitBody(stmts: Stmt[]): void {
    for (const s of stmts) {
      this.flushComments(s.loc.line, this.fn?.info.def.loc.line ?? 0);
      if (this.gapBefore(s.loc.line)) this.blank();
      this.stmt(s);
      this.flushStatementComments(s);
    }
  }

  private stmt(s: Stmt): void {
    const line = s.loc.line;
    switch (s.kind) {
      case "Assign":
        return this.assign(s.target, s.value, s, undefined);
      case "AnnAssign":
        return this.assign({ kind: "Name", id: s.target, loc: s.loc }, s.value, s, s.annotation);
      case "AugAssign":
        return this.augAssign(s);
      case "ExprStmt":
        if (s.expr.kind === "Str") return; // docstring
        if (s.expr.kind === "Call" && s.expr.func.kind === "Name" && s.expr.func.id === "print" && !this.isUserName("print")) {
          return this.line(this.print(s.expr), line);
        }
        return this.line(`${this.expr(s.expr).c};`, line);
      case "Pass":
      case "Global":
        return;
      case "Break":
        return this.line("break;", line);
      case "Continue":
        return this.line("continue;", line);
      case "Return":
        return this.returnStmt(s);
      case "If":
        return this.ifStmt(s, false);
      case "While":
        this.line(`while (${this.cond(s.test)}) {`, line);
        this.block(s.body);
        return this.line("}");
      case "For":
        return this.forStmt(s);
      case "Import":
      case "FromImport":
      case "FunctionDef":
        return; // reported in prepareLocals
    }
  }

  private block(body: Stmt[]): void {
    this.indent++;
    this.emitBody(body);
    this.flushBlockEnd(body);
    this.indent--;
  }

  private assign(target: Expr, value: Expr | undefined, s: Stmt, ann: TypeAnn | undefined): void {
    const line = s.loc.line;
    if (target.kind === "Name") {
      const local = this.fn?.locals.get(target.id);
      if (local?.hoisted && !local.hoisted.annotated && isAuto(local.type) && value) {
        local.type = this.declType(undefined, value, s.loc); // dry run: first assignment decides
      }
      if (local && local.inlineAt === s && !local.declared) {
        local.type = this.declType(ann, value, s.loc);
        local.declared = true;
        const cls = value && this.constructedClass(value);
        if (cls && value.kind === "Call") return this.line(this.objectDecl(cls, target.id, value), line);
        if (!value) {
          const init = isString(local.type) || local.type.object ? "" : local.type.base === "bool" ? " = false" : " = 0";
          return this.line(`${declare(local.type, target.id)}${init};`, line);
        }
        if (value.kind === "List") return this.arrayDecl(declare(local.type, target.id), value, local.type, line);
        return this.line(`${declare(local.type, target.id)} = ${this.expr(value).c};`, line);
      }
      if (!value) return; // bare annotation of an existing variable
      const g = this.fn && !local && this.globals.get(target.id);
      if (g && g.isConst) this.error(s.loc, `'${target.id}' is a constant`);
    }
    if (!value) {
      this.error(s.loc, "annotations are only allowed on simple names");
      return;
    }
    if (value.kind === "List") {
      this.error(value.loc, "arrays cannot be reassigned; assign single elements instead (a[i] = ...)");
      return;
    }
    const t = this.expr(target);
    this.line(`${t.c} = ${this.expr(value).c};`, line);
  }

  private augAssign(s: Stmt & { kind: "AugAssign" }): void {
    const target = this.expr(s.target);
    const value = this.expr(s.value);
    const line = s.loc.line;
    switch (s.op) {
      case "/=":
        if (isInteger(target.t)) {
          this.error(s.loc, `'/=' would make an integer a float in Python; use '//=' for integer division`);
        }
        return this.line(`${target.c} /= ${value.c};`, line);
      case "//=":
        if (isFloating(target.t) || isFloating(value.t)) return this.line(`${target.c} = floor(${target.c} / ${this.wrap(value, PREC.mul + 1)});`, line);
        return this.line(`${target.c} /= ${value.c};`, line);
      case "%=":
        if (isFloating(target.t) || isFloating(value.t)) return this.line(`${target.c} = fmod(${target.c}, ${value.c});`, line);
        return this.line(`${target.c} %= ${value.c};`, line);
      case "**=":
        return this.line(`${target.c} = pow(${target.c}, ${value.c});`, line);
      default:
        return this.line(`${target.c} ${s.op} ${value.c};`, line);
    }
  }

  private returnStmt(s: Stmt & { kind: "Return" }): void {
    const fn = this.fn!;
    if (!s.value || s.value.kind === "None") {
      fn.returnTypes.push(VOID);
      if (fn.info.retAnnotated && fn.info.ret.base !== "void") this.error(s.loc, `${fn.info.name}() must return a ${fn.info.ret.base}`);
      return this.line("return;", s.loc.line);
    }
    const v = this.expr(s.value);
    fn.returnTypes.push(v.literal ? STRING : v.t);
    if (fn.info.ret.base === "void" && (fn.info.retAnnotated || fn.info.name === "setup" || fn.info.name === "loop")) {
      this.error(s.loc, `${fn.info.name}() does not return a value`);
    }
    this.line(`return ${v.c};`, s.loc.line);
  }

  private ifStmt(s: Stmt & { kind: "If" }, isElse: boolean): void {
    const head = `if (${this.cond(s.test)}) {`;
    this.line(isElse ? `} else ${head}` : head, s.loc.line);
    this.block(s.body);
    if (s.orelse.length === 1 && s.orelse[0].kind === "If" && s.orelse[0].isElif) {
      return this.ifStmt(s.orelse[0], true);
    }
    if (s.orelse.length > 0) {
      this.line("} else {");
      this.block(s.orelse);
    }
    this.line("}");
  }

  private forStmt(s: Stmt & { kind: "For" }): void {
    const line = s.loc.line;
    const local = this.fn?.locals.get(s.target);
    const iter = s.iter;

    if (iter.kind === "Call" && iter.func.kind === "Name" && iter.func.id === "range" && !this.isUserName("range")) {
      if (iter.keywords.length || iter.args.length < 1 || iter.args.length > 3) {
        this.error(iter.loc, "range() takes 1 to 3 positional arguments");
        return;
      }
      const [startE, stopE] = iter.args.length === 1 ? [undefined, iter.args[0]] : [iter.args[0], iter.args[1]];
      const start = startE ? this.expr(startE) : { c: "0", p: PREC.primary, t: INT };
      const stop = this.expr(stopE);
      let step = 1n;
      if (iter.args.length === 3) {
        const lit = intLiteralValue(iter.args[2]);
        if (lit === undefined || lit === 0n) {
          this.error(iter.args[2].loc, "the step of range() must be a non-zero integer literal");
          return;
        }
        step = lit;
      }
      let decl = "";
      if (local?.forOnly) {
        const t = arithmetic(start.t, stop.t);
        decl = `${isAuto(t) ? "int" : t.base} `;
        local.type = isAuto(t) ? INT : t;
        local.declared = true;
      }
      const v = s.target;
      const cmp = step > 0n ? "<" : ">";
      const inc = step === 1n ? `${v}++` : step === -1n ? `${v}--` : step > 0n ? `${v} += ${step}` : `${v} -= ${-step}`;
      this.line(`for (${decl}${v} = ${start.c}; ${v} ${cmp} ${this.wrap(stop, PREC.rel + 1)}; ${inc}) {`, line);
      this.block(s.body);
      this.line("}");
      return;
    }

    if (iter.kind === "List") {
      // for x in [1, 2, 3]: → a temporary const array (no std::initializer_list on AVR)
      if (!local?.forOnly) {
        this.error(s.targetLoc, `the loop variable '${s.target}' of a for loop over a list cannot be used outside the loop`);
        return;
      }
      const t = this.declType(undefined, iter, iter.loc);
      const tmp = `${s.target}_items_${line}`;
      this.line(`const ${declare(t, tmp)} = ${this.arrayInit(iter, t)};`, line);
      local.type = elementOf(t);
      local.declared = true;
      this.line(`for (${local.type.base} ${s.target} : ${tmp}) {`, line);
      this.block(s.body);
      this.line("}");
      return;
    }

    const it = this.expr(iter);
    if (it.t.array) {
      if (!local?.forOnly) {
        this.error(s.targetLoc, `the loop variable '${s.target}' of a for loop over an array cannot be used outside the loop`);
        return;
      }
      local.type = elementOf(it.t);
      local.declared = true;
      this.line(`for (${local.type.base} ${s.target} : ${it.c}) {`, line);
      this.block(s.body);
      this.line("}");
      return;
    }
    this.error(iter.loc, "for loops support range(...), arrays and list literals");
  }

  /** print(a, b, sep=" ", end="\n") → Serial.print(a); Serial.print(" "); Serial.println(b); */
  private print(call: Expr & { kind: "Call" }): string {
    let sep = " ";
    let end = "\n";
    for (const k of call.keywords) {
      if ((k.name === "sep" || k.name === "end") && k.value.kind === "Str") {
        if (k.name === "sep") sep = k.value.value;
        else end = k.value.value;
      } else {
        this.error(k.loc, k.name === "sep" || k.name === "end" ? `${k.name}= must be a string literal` : `print() does not support ${k.name}=`);
      }
    }
    const parts: string[] = [];
    call.args.forEach((a, i) => {
      if (i > 0 && sep !== "") parts.push(printArg(sep));
      if (a.kind === "FString") {
        // print(f"T = {t:.1f}") → Serial.print(F("T = ")); Serial.print(t, 1); — no String object needed
        parts.push(...this.fstringPrintArgs(a));
        return;
      }
      const e = this.expr(a);
      parts.push(a.kind === "Str" ? printArg(a.value) : e.c);
    });
    const calls = parts.map((p) => `Serial.print(${p});`);
    if (end === "\n") {
      if (calls.length === 0) calls.push("Serial.println();");
      else calls[calls.length - 1] = calls[calls.length - 1].replace(/^Serial\.print\(/, "Serial.println(");
    } else if (end !== "") {
      calls.push(`Serial.print(${printArg(end)});`);
    }
    return calls.join(" ");
  }

  /** Serial.print arguments for the parts of an f-string; format specs map to print's second argument. */
  private fstringPrintArgs(e: Expr & { kind: "FString" }): string[] {
    const args: string[] = [];
    for (const part of e.parts) {
      if (part.kind === "text") {
        if (part.value !== "") args.push(printArg(part.value));
        continue;
      }
      const x = this.expr(part.expr);
      const spec = part.spec ?? "";
      const decimals = /^\.(\d+)f?$/.exec(spec);
      const second = decimals ? decimals[1] : ({ "": "", d: "", f: "6", x: "HEX", b: "BIN", o: "OCT" } as Record<string, string>)[spec];
      if (second === undefined) {
        this.formatSpec(x, spec, e.loc); // reports the unsupported spec
        args.push(x.c);
      } else {
        args.push(second ? `${x.c}, ${second}` : x.c);
      }
    }
    if (args.length === 0) args.push(printArg(""));
    return args;
  }

  /** Condition with Python truthiness for strings. */
  private cond(test: Expr): string {
    const e = this.expr(test);
    if (isString(e.t) && !e.literal) return `${this.wrap(e, PREC.primary)}.length() > 0`;
    return e.c;
  }

  // ================================================================ expressions

  private wrap(e: CExpr, min: number): string {
    return e.p < min ? `(${e.c})` : e.c;
  }

  private expr(e: Expr): CExpr {
    switch (e.kind) {
      case "Name":
        return this.name(e);
      case "Int":
        return intLiteral(e.value, e.raw.replace(/_/g, ""), false, e.loc, (l, m) => this.error(l, m));
      case "Float":
        return { c: floatLiteral(e.raw), p: PREC.primary, t: FLOAT };
      case "Str":
        return { c: cStringLiteral(e.value), p: PREC.primary, t: STRING, literal: true };
      case "FString":
        return this.fstring(e);
      case "Bool":
        return { c: e.value ? "true" : "false", p: PREC.primary, t: BOOL };
      case "None":
        this.error(e.loc, "None is only supported as 'return None'");
        return { c: "0", p: PREC.primary, t: AUTO };
      case "List":
        this.error(e.loc, "list literals are only supported as the initial value of a variable");
        return { c: "{}", p: PREC.primary, t: AUTO };
      case "Unary":
        return this.unary(e);
      case "Binary":
        return this.binary(e);
      case "Compare": {
        const ops = e.ops.map((op, i) => {
          let l = this.expr(e.operands[i]);
          const r = this.expr(e.operands[i + 1]);
          const p = op === "==" || op === "!=" ? PREC.eq : PREC.rel;
          if (l.literal && isString(r.t) && !r.literal) l = { ...l, c: `String(${l.c})`, literal: false };
          return { c: `${this.wrap(l, p)} ${op} ${this.wrap(r, p + 1)}`, p, t: BOOL };
        });
        if (ops.length === 1) return ops[0];
        return { c: ops.map((o) => this.wrap(o, PREC.land + 1)).join(" && "), p: PREC.land, t: BOOL };
      }
      case "BoolOp": {
        const p = e.op === "and" ? PREC.land : PREC.lor;
        const op = e.op === "and" ? "&&" : "||";
        // `a && b || c` → `(a && b) || c` (clearer, and avoids gcc -Wparentheses)
        const min = e.op === "or" ? PREC.land + 1 : p;
        return { c: `${this.wrap(this.condExpr(e.left), min)} ${op} ${this.wrap(this.condExpr(e.right), Math.max(min, p + 1))}`, p, t: BOOL };
      }
      case "IfExp": {
        const body = this.expr(e.body);
        const orelse = this.expr(e.orelse);
        const t = unify(body.literal ? STRING : body.t, orelse.literal ? STRING : orelse.t);
        if (!t) this.error(e.loc, "both branches of a conditional expression must have the same type");
        const bodyC = body.literal && !orelse.literal ? `String(${body.c})` : this.wrap(body, PREC.cond);
        const orelseC = orelse.literal && !body.literal ? `String(${orelse.c})` : this.wrap(orelse, PREC.cond);
        return { c: `${this.wrap(this.condExpr(e.test), PREC.lor)} ? ${bodyC} : ${orelseC}`, p: PREC.cond, t: t ?? AUTO };
      }
      case "Call":
        return this.call(e);
      case "Attribute": {
        const scoped = this.scopedName(e);
        if (scoped) return { c: scoped, p: PREC.primary, t: AUTO };
        const v = this.expr(e.value);
        return { c: `${this.wrap(v, PREC.primary)}.${e.attr}`, p: PREC.primary, t: AUTO };
      }
      case "Subscript": {
        const v = this.expr(e.value);
        const idx = this.expr(e.index);
        const lit = intLiteralValue(e.index);
        if (lit !== undefined && lit < 0n) this.error(e.index.loc, "negative indexes are not supported");
        return { c: `${this.wrap(v, PREC.primary)}[${idx.c}]`, p: PREC.primary, t: v.t.array ? elementOf(v.t) : AUTO };
      }
    }
  }

  /** Operand of and/or/not/?: — applies string truthiness. */
  private condExpr(e: Expr): CExpr {
    const x = this.expr(e);
    if (isString(x.t) && !x.literal) return { c: `${this.wrap(x, PREC.primary)}.length() > 0`, p: PREC.rel, t: BOOL };
    return x;
  }

  private name(e: Expr & { kind: "Name" }): CExpr {
    const id = e.id;
    const local = this.fn?.locals.get(id);
    if (local) return { c: id, p: PREC.primary, t: local.type };
    const param = this.fn?.info.params.find((p) => p.name === id);
    if (param) return { c: id, p: PREC.primary, t: param.type };
    const g = this.globals.get(id);
    if (g) return { c: id, p: PREC.primary, t: g.type };
    if (ARDUINO_CONSTANTS.has(id)) return { c: id, p: PREC.primary, t: INT };
    return { c: id, p: PREC.primary, t: AUTO }; // Arduino API, library constant, …: the C++ compiler checks it
  }

  private isUserName(id: string): boolean {
    return this.funcs.has(id) || this.globals.has(id) || !!this.fn?.locals.has(id);
  }

  private unary(e: Expr & { kind: "Unary" }): CExpr {
    if (e.op === "not") return { c: `!${this.wrap(this.condExpr(e.operand), PREC.unary)}`, p: PREC.unary, t: BOOL };
    if (e.op === "-" && e.operand.kind === "Int") {
      return intLiteral(e.operand.value, e.operand.raw.replace(/_/g, ""), true, e.loc, (l, m) => this.error(l, m));
    }
    const x = this.expr(e.operand);
    if (e.op === "+") return x;
    const t = e.op === "~" ? arithmetic(x.t, INT) : isFloating(x.t) ? x.t : arithmetic(x.t, INT);
    return { c: `${e.op}${this.wrap(x, PREC.unary)}`, p: PREC.unary, t };
  }

  private binary(e: Expr & { kind: "Binary" }): CExpr {
    // constant-fold int ** non-negative int (pow() returns a float)
    if (e.op === "**") {
      const b = intLiteralValue(e.left);
      const x = intLiteralValue(e.right);
      if (b !== undefined && x !== undefined && x >= 0n) {
        const v = b ** x;
        return intLiteral(v < 0n ? -v : v, (v < 0n ? -v : v).toString(), v < 0n, e.loc, (l, m) => this.error(l, m));
      }
    }
    const l = this.expr(e.left);
    const r = this.expr(e.right);
    const bin = (op: string, p: number, t: CType): CExpr => ({ c: `${this.wrap(l, p)} ${op} ${this.wrap(r, p + 1)}`, p, t });
    // Shifts and bitwise operators: parenthesise compound operands (clearer, and avoids gcc -Wparentheses).
    const bitwise = (op: string, p: number, t: CType): CExpr => ({ c: `${this.wrap(l, PREC.unary)} ${op} ${this.wrap(r, PREC.unary)}`, p, t });

    switch (e.op) {
      case "+":
        if (isString(l.t) || isString(r.t)) {
          // "a" + x in C++ is pointer arithmetic: make sure the left operand is a String object
          const left = isString(l.t) && !l.literal ? this.wrap(l, PREC.add) : `String(${l.c})`;
          return { c: `${left} + ${this.wrap(r, PREC.add + 1)}`, p: PREC.add, t: STRING };
        }
        return bin("+", PREC.add, arithmetic(l.t, r.t));
      case "-":
        return bin("-", PREC.add, arithmetic(l.t, r.t));
      case "*":
        return bin("*", PREC.mul, arithmetic(l.t, r.t));
      case "/":
        // Python's / is always true division
        if (isFloating(l.t) || isFloating(r.t)) return bin("/", PREC.mul, FLOAT);
        return { c: `(float)${this.wrap(l, PREC.unary)} / ${this.wrap(r, PREC.mul + 1)}`, p: PREC.mul, t: FLOAT };
      case "//":
        if (isFloating(l.t) || isFloating(r.t)) return { c: `floor(${l.c} / ${this.wrap(r, PREC.mul + 1)})`, p: PREC.primary, t: FLOAT };
        return bin("/", PREC.mul, arithmetic(l.t, r.t));
      case "%":
        if (isFloating(l.t) || isFloating(r.t)) return { c: `fmod(${l.c}, ${r.c})`, p: PREC.primary, t: FLOAT };
        return bin("%", PREC.mul, arithmetic(l.t, r.t));
      case "**":
        return { c: `pow(${l.c}, ${r.c})`, p: PREC.primary, t: FLOAT };
      case "<<":
      case ">>":
        return bitwise(e.op, PREC.shift, arithmetic(l.t, INT));
      case "&":
        return bitwise("&", PREC.band, arithmetic(l.t, r.t));
      case "^":
        return bitwise("^", PREC.bxor, arithmetic(l.t, r.t));
      case "|":
        return bitwise("|", PREC.bor, arithmetic(l.t, r.t));
    }
  }

  /**
   * f-string format specs Arduino's String can do: `.2f`/`.2` → String(x, 2), `f` → 6 decimals,
   * `d` → String(x), `x`/`b`/`o` → String(x, HEX/BIN/OCT). Width, fill and alignment are not supported.
   */
  private formatSpec(x: CExpr, spec: string, loc: Loc): string | undefined {
    if (spec === "") return undefined;
    const decimals = /^\.(\d+)f?$/.exec(spec);
    if (decimals) return `String(${x.c}, ${decimals[1]})`;
    switch (spec) {
      case "f":
        return `String(${x.c}, 6)`;
      case "d":
        return `String(${x.c})`;
      case "x":
        return `String(${x.c}, HEX)`;
      case "b":
        return `String(${x.c}, BIN)`;
      case "o":
        return `String(${x.c}, OCT)`;
    }
    this.error(loc, `f-string format '{…:${spec}}' is not supported; py-ard supports .Nf, f, d, x, b and o`);
    return undefined;
  }

  private fstring(e: Expr & { kind: "FString" }): CExpr {
    const pieces: string[] = [];
    for (const part of e.parts) {
      if (part.kind === "text") {
        pieces.push(cStringLiteral(part.value));
      } else {
        const x = this.expr(part.expr);
        const formatted = part.spec !== undefined ? this.formatSpec(x, part.spec, e.loc) : undefined;
        if (formatted) pieces.push(formatted);
        else pieces.push(pieces.length === 0 && !isString(x.t) ? `String(${x.c})` : this.wrap(x, PREC.add + 1));
      }
    }
    if (pieces.length === 0) return { c: `String("")`, p: PREC.primary, t: STRING };
    if (!pieces[0].startsWith("String(")) pieces[0] = `String(${pieces[0]})`;
    return { c: pieces.join(" + "), p: pieces.length > 1 ? PREC.add : PREC.primary, t: STRING };
  }

  private call(e: Expr & { kind: "Call" }): CExpr {
    const args = () => e.args.map((a) => this.expr(a));
    const verbatim = (fn: string, t: CType): CExpr => ({ c: `${fn}(${args().map((a) => a.c).join(", ")})`, p: PREC.primary, t });

    if (e.func.kind !== "Name") {
      if (e.keywords.length) this.error(e.keywords[0].loc, "keyword arguments are only supported for print()");
      const f = this.expr(e.func);
      let t = AUTO;
      if (e.func.kind === "Attribute" && e.func.value.kind === "Name" && /^Serial\d?$/.test(e.func.value.id)) {
        t = SERIAL_RETURN_TYPES[e.func.attr] ?? AUTO;
      }
      return verbatim(this.wrap(f, PREC.primary), t);
    }
    const id = e.func.id;
    if (e.keywords.length && !(id === "print" && !this.isUserName(id))) {
      this.error(e.keywords[0].loc, "keyword arguments are only supported for print()");
    }

    const user = this.funcs.get(id);
    if (user) {
      const required = user.params.filter((p) => p.default === undefined).length;
      if (e.args.length < required || e.args.length > user.params.length) {
        this.error(e.loc, `${id}() takes ${required === user.params.length ? required : `${required} to ${user.params.length}`} argument(s), got ${e.args.length}`);
      }
      return verbatim(id, user.ret);
    }
    if (this.imported.has(id)) return verbatim(id, { base: id, object: true });
    if (this.isUserName(id)) return verbatim(id, AUTO);

    const one = (): CExpr | undefined => {
      if (e.args.length !== 1) {
        this.error(e.loc, `${id}() takes exactly one argument`);
        return undefined;
      }
      return this.expr(e.args[0]);
    };
    switch (id) {
      case "print":
        this.error(e.loc, "print() can only be used as a statement");
        return { c: "0", p: PREC.primary, t: VOID };
      case "range":
        this.error(e.loc, "range() is only supported in for loops");
        return { c: "0", p: PREC.primary, t: AUTO };
      case "len": {
        const x = one();
        if (!x) return { c: "0", p: PREC.primary, t: INT };
        if (x.t.array) return { c: `(int)(sizeof(${x.c}) / sizeof(${this.wrap(x, PREC.primary)}[0]))`, p: PREC.unary, t: INT };
        // String::length() is unsigned: cast, so `i < len(s)` compares two ints (no -Wsign-compare warning)
        if (isString(x.t)) return { c: `(int)${x.literal ? `String(${x.c})` : this.wrap(x, PREC.primary)}.length()`, p: PREC.unary, t: INT };
        this.error(e.loc, "len() supports arrays and strings");
        return { c: "0", p: PREC.primary, t: INT };
      }
      case "int":
      case "float":
      case "bool": {
        const x = one();
        if (!x) return { c: "0", p: PREC.primary, t: INT };
        const t = id === "int" ? INT : id === "float" ? FLOAT : BOOL;
        if (isString(x.t) && id !== "bool") {
          const s = x.literal ? `String(${x.c})` : this.wrap(x, PREC.primary);
          return { c: `${s}.${id === "int" ? "toInt" : "toFloat"}()`, p: PREC.primary, t: id === "int" ? LONG : FLOAT };
        }
        return { c: `(${t.base})${this.wrap(x, PREC.unary)}`, p: PREC.unary, t };
      }
      case "str": {
        const x = one();
        return { c: `String(${x?.c ?? ""})`, p: PREC.primary, t: STRING };
      }
      case "ord": {
        // ord("0") → '0' (Python has no char literals); ord(s) → s.charAt(0)
        if (e.args.length === 1 && e.args[0].kind === "Str") {
          const s = e.args[0].value;
          if (s.length !== 1 || s.charCodeAt(0) > 127) {
            this.error(e.loc, "ord() needs a single ASCII character, e.g. ord(\"0\")");
            return { c: "0", p: PREC.primary, t: INT };
          }
          return { c: charLiteral(s), p: PREC.primary, t: INT };
        }
        const x = one();
        if (x && isString(x.t)) return { c: `${this.wrap(x, PREC.primary)}.charAt(0)`, p: PREC.primary, t: INT };
        if (x) this.error(e.loc, "ord() takes a one-character string");
        return { c: "0", p: PREC.primary, t: INT };
      }
      case "chr": {
        const x = one();
        return { c: `(char)${x ? this.wrap(x, PREC.unary) : "0"}`, p: PREC.unary, t: { base: "char" } };
      }
      case "round":
        return verbatim(id, LONG);
      case "byref": {
        // byref(x) → &x: pass a variable to a C++ function that writes into it (out-parameter)
        const x = one();
        if (x && e.args[0].kind !== "Name" && e.args[0].kind !== "Attribute" && e.args[0].kind !== "Subscript") {
          this.error(e.loc, "byref() needs a variable, e.g. byref(temperature)");
        }
        return { c: `&${x ? this.wrap(x, PREC.unary) : "0"}`, p: PREC.unary, t: AUTO };
      }
    }
    const castType = CAST_TYPES[id];
    if (castType) {
      // byte(x), ulong(x), uint8_t(x), … → C-style casts
      const x = one();
      return { c: `(${castType})${x ? this.wrap(x, PREC.unary) : "0"}`, p: PREC.unary, t: { base: castType } };
    }
    if (ARITH_BUILTINS.has(id)) {
      const a = args();
      const t = a.reduce<CType>((acc, x, i) => (i === 0 ? x.t : arithmetic(acc, x.t)), AUTO);
      return { c: `${id}(${a.map((x) => x.c).join(", ")})`, p: PREC.primary, t };
    }
    return verbatim(id, ARDUINO_RETURN_TYPES[id] ?? AUTO);
  }

  // ================================================================ output

  /** Adds a C++ line; with `pyLine`, a trailing `#` comment of that Python line is appended. */
  private line(text: string, pyLine?: number): void {
    let out = "  ".repeat(this.indent) + text;
    if (pyLine !== undefined) {
      const i = this.comments.findIndex((c, i) => !this.commentDone[i] && c.trailing && c.line === pyLine);
      if (i >= 0) {
        this.commentDone[i] = true;
        out += "  " + cComment(this.comments[i].text);
      }
      this.srcLine = pyLine;
    }
    this.out.push({ text: out, pyLine });
  }

  /**
   * True if the source has a blank line between what was emitted last and `line`. Lines that emit
   * nothing (`global`, `else:`, imports) don't count as blank.
   */
  private gapBefore(line: number): boolean {
    if (this.srcLine === 0 || line <= this.srcLine + 1) return false;
    if (!this.nonBlank) return true;
    for (let l = this.srcLine + 1; l < line; l++) if (!this.nonBlank.has(l)) return true;
    return false;
  }

  /**
   * Emits the not yet emitted comments with after < line < before, as full lines at the current
   * indentation. `maxColumn` 0 limits it to unindented comments (module level).
   */
  private flushComments(before: number, after = 0, maxColumn = Infinity): void {
    for (let i = 0; i < this.comments.length; i++) {
      const c = this.comments[i];
      if (c.line >= before) break;
      if (this.commentDone[i] || c.line <= after || c.column > maxColumn) continue;
      this.emitComment(i);
    }
  }

  /**
   * Comments after a block's last statement belong to the block while they are indented at least
   * as far as its statements (and no code comes in between); left-over trailing comments of the
   * block's lines (e.g. after `pass`) go here too.
   */
  private flushBlockEnd(body: Stmt[]): void {
    if (body.length === 0 || this.comments.length === 0) return;
    const column = body[0].loc.column;
    const last = endLine(body.at(-1)!);
    const first = body[0].loc.line;
    const next = this.options.codeLines?.find((l) => l > last) ?? Infinity;
    for (let i = 0; i < this.comments.length; i++) {
      const c = this.comments[i];
      if (this.commentDone[i] || c.line < first) continue;
      if (c.line >= next || (c.line > last && c.column < column)) break;
      this.emitComment(i);
    }
  }

  private emitComment(i: number): void {
    const c = this.comments[i];
    if (this.gapBefore(c.line)) this.blank();
    this.commentDone[i] = true;
    this.out.push({ text: "  ".repeat(this.indent) + cComment(c.text), pyLine: c.line });
    this.srcLine = c.line;
  }

  private blank(): void {
    if (this.out.length > 0 && this.out[this.out.length - 1].text !== "") this.out.push({ text: "" });
  }

  private render(): string {
    const header: string[] = [
      `// Generated by py-ard from ${this.options.sourceName} - do not edit, changes will be overwritten.`,
      "#include <Arduino.h>",
      ...this.includes.map((h) => `#include <${h}>`),
      "",
    ];
    // Prototypes: Arduino's own prototype generation does not work together with #line directives.
    for (const f of this.funcs.values()) {
      const params = f.params.map((p) => declare(p.type, p.name) + (p.default ? ` = ${this.expr(p.default).c}` : "")).join(", ");
      header.push(`${f.ret.base} ${f.name}(${params});`);
    }
    header.push("");

    const useLines = this.options.lineDirectives !== false;
    const file = this.options.lineFile.replace(/\\/g, "/").replace(/"/g, '\\"');
    const body: string[] = [];
    let mapped: number | undefined;
    for (const l of this.out) {
      if (useLines && l.pyLine !== undefined && mapped !== l.pyLine) {
        body.push(`#line ${l.pyLine} "${file}"`);
        mapped = l.pyLine;
      }
      body.push(l.text);
      if (mapped !== undefined) mapped++;
    }
    return [...header, ...body].join("\n") + "\n";
  }

  // ================================================================ helpers

  private checkDeclName(name: string, loc: Loc, allowed: string[] = []): void {
    if (RESERVED_DECL_NAMES.has(name) && !allowed.includes(name)) this.error(loc, `'${name}' is a C++ keyword; choose another name`);
    if (!allowed.includes(name) && (name === "setup" || name === "loop")) this.error(loc, `'${name}' is reserved for the Arduino ${name}() function`);
  }

  private silently<T>(f: () => T): T {
    const savedDiags = this.diags;
    const savedOut = this.out;
    const savedIndent = this.indent;
    const savedDone = [...this.commentDone];
    const savedSrcLine = this.srcLine;
    this.diags = [];
    this.out = [];
    try {
      return f();
    } finally {
      this.diags = savedDiags;
      this.out = savedOut;
      this.indent = savedIndent;
      this.commentDone = savedDone;
      this.srcLine = savedSrcLine;
    }
  }

  private error(loc: Loc, message: string): void {
    const d: Diagnostic = { severity: "error", line: loc.line, column: loc.column, length: loc.length, message, source: "semantic" };
    if (!this.diags.some((x) => x.line === d.line && x.column === d.column && x.message === d.message)) this.diags.push(d);
  }

  private errorCount(): number {
    return this.realDiags.filter((d) => d.severity === "error").length;
  }
}

// ================================================================ free helpers

function walkStmts(stmts: Stmt[], visit: (s: Stmt, depth: number) => void, depth = 0): void {
  for (const s of stmts) {
    visit(s, depth);
    if (s.kind === "If") {
      walkStmts(s.body, visit, depth + 1);
      walkStmts(s.orelse, visit, depth + 1);
    } else if (s.kind === "While" || s.kind === "For") {
      walkStmts(s.body, visit, depth + 1);
    }
  }
}

/**
 * Where names occur in a function body, as chains of enclosing blocks (outermost first).
 * `onlyInBlockOf(name, stmt)`: every occurrence of `name` lies inside the block that directly
 * contains `stmt` — then a C++ declaration at `stmt` is visible wherever the name is used.
 */
function collectOccurrences(body: Stmt[]) {
  const chainOf = new Map<Stmt, Stmt[][]>();
  const uses = new Map<string, Stmt[][][]>();
  const use = (name: string, chain: Stmt[][]) => {
    const list = uses.get(name) ?? [];
    list.push(chain);
    uses.set(name, list);
  };
  const exprs = (s: Stmt): (Expr | undefined)[] => {
    switch (s.kind) {
      case "Assign":
      case "AugAssign":
        return [s.target, s.value];
      case "AnnAssign":
        return [s.value];
      case "ExprStmt":
        return [s.expr];
      case "Return":
        return [s.value];
      case "If":
      case "While":
        return [s.test];
      case "For":
        return [s.iter];
      default:
        return [];
    }
  };
  const visit = (block: Stmt[], chain: Stmt[][]): void => {
    const here = [...chain, block];
    for (const s of block) {
      chainOf.set(s, here);
      for (const e of exprs(s)) walkExprNames(e, (n) => use(n.id, here));
      if (s.kind === "AnnAssign") use(s.target, here);
      if (s.kind === "For") use(s.target, [...here, s.body]);
      if (s.kind === "If") {
        visit(s.body, here);
        visit(s.orelse, here);
      } else if (s.kind === "While" || s.kind === "For") {
        visit(s.body, here);
      }
    }
  };
  visit(body, []);
  return {
    onlyInBlockOf(name: string, stmt: Stmt): boolean {
      const chain = chainOf.get(stmt);
      const block = chain?.[chain.length - 1];
      return !!block && (uses.get(name) ?? []).every((c) => c.includes(block));
    },
  };
}

/** Visits every call in a statement's own expressions (not in nested blocks). */
function forEachCall(s: Stmt, visit: (call: Expr & { kind: "Call" }) => void): void {
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    const node = n as { kind?: string };
    if (node.kind === "Call") visit(node as Expr & { kind: "Call" });
    for (const [k, v] of Object.entries(node)) if (k !== "body" && k !== "orelse" && k !== "loc") walk(v);
  };
  walk(s);
}

/** True when some function calls print() but no function calls Serial.begin(...). */
function usesPrintWithoutBegin(defs: (Stmt & { kind: "FunctionDef" })[]): boolean {
  let print = false;
  let begin = false;
  const userPrint = defs.some((d) => d.name === "print");
  const visitExpr = (e: Expr | undefined): void => {
    if (!e || typeof e !== "object") return;
    if (e.kind === "Call") {
      if (e.func.kind === "Name" && e.func.id === "print" && !userPrint) print = true;
      if (e.func.kind === "Attribute" && e.func.attr === "begin" && e.func.value.kind === "Name" && e.func.value.id === "Serial") begin = true;
    }
    for (const v of Object.values(e)) {
      if (Array.isArray(v)) v.forEach((x) => x && typeof x === "object" && "kind" in x && visitExpr(x as Expr));
      else if (v && typeof v === "object" && "kind" in v) visitExpr(v as Expr);
    }
  };
  for (const d of defs) {
    walkStmts(d.body, (s) => {
      for (const v of Object.values(s)) {
        if (v && typeof v === "object" && !Array.isArray(v) && "kind" in v) visitExpr(v as Expr);
      }
    });
  }
  return print && !begin;
}

/** Visits every Name read in an expression, in evaluation order. */
function walkExprNames(e: Expr | undefined, visit: (n: Expr & { kind: "Name" }) => void): void {
  if (!e) return;
  switch (e.kind) {
    case "Name":
      return visit(e);
    case "List":
      return e.elts.forEach((x) => walkExprNames(x, visit));
    case "FString":
      return e.parts.forEach((p) => p.kind === "expr" && walkExprNames(p.expr, visit));
    case "Unary":
      return walkExprNames(e.operand, visit);
    case "Binary":
    case "BoolOp":
      walkExprNames(e.left, visit);
      return walkExprNames(e.right, visit);
    case "Compare":
      return e.operands.forEach((x) => walkExprNames(x, visit));
    case "IfExp":
      walkExprNames(e.test, visit);
      walkExprNames(e.body, visit);
      return walkExprNames(e.orelse, visit);
    case "Call":
      walkExprNames(e.func, visit);
      e.args.forEach((x) => walkExprNames(x, visit));
      return e.keywords.forEach((k) => walkExprNames(k.value, visit));
    case "Attribute":
      return walkExprNames(e.value, visit);
    case "Subscript":
      walkExprNames(e.value, visit);
      return walkExprNames(e.index, visit);
    default:
      return;
  }
}

function findStmt(stmts: Stmt[], pred: (s: Stmt) => boolean): Stmt | undefined {
  let found: Stmt | undefined;
  walkStmts(stmts, (s) => {
    if (!found && pred(s)) found = s;
  });
  return found;
}

/** `#` comment text → `//` comment. A trailing backslash would continue a C++ `//` comment onto the next line. */
function cComment(text: string): string {
  const t = text.trimEnd();
  return "//" + (t.endsWith("\\") ? t + " ." : t);
}

function endLine(s: Stmt): number {
  if (s.kind === "If") return endLine((s.orelse.length ? s.orelse : s.body).at(-1) ?? s);
  if (s.kind === "While" || s.kind === "For" || s.kind === "FunctionDef") return s.body.length ? endLine(s.body.at(-1)!) : s.loc.line;
  return s.loc.line;
}

function isLiteralInit(e: Expr): boolean {
  switch (e.kind) {
    case "Int":
    case "Float":
    case "Str":
    case "Bool":
      return true;
    case "Unary":
      return (e.op === "-" || e.op === "+") && (e.operand.kind === "Int" || e.operand.kind === "Float");
    case "List":
      return e.elts.every(isLiteralInit);
    case "Name":
      return ARDUINO_CONSTANTS.has(e.id);
    default:
      return false;
  }
}

function intLiteralValue(e: Expr): bigint | undefined {
  if (e.kind === "Int") return e.value;
  if (e.kind === "Unary" && e.op === "-" && e.operand.kind === "Int") return -e.operand.value;
  if (e.kind === "Unary" && e.op === "+" && e.operand.kind === "Int") return e.operand.value;
  return undefined;
}

/** Integer literal with the suffix its magnitude needs on AVR (int is 16 bit). */
function intLiteral(value: bigint, raw: string, negative: boolean, loc: Loc, error: (l: Loc, m: string) => void): CExpr {
  const sign = negative ? "-" : "";
  const p = negative ? PREC.unary : PREC.primary;
  if (value <= 32767n) return { c: `${sign}${raw}`, p, t: INT };
  if (value <= 2147483647n) return { c: `${sign}${raw}L`, p, t: LONG };
  if (value <= 4294967295n && !negative) return { c: `${raw}UL`, p, t: ULONG };
  error(loc, "integer literal is too large for a 32-bit long");
  return { c: `${sign}${raw}`, p, t: LONG };
}

function floatLiteral(raw: string): string {
  let s = raw.replace(/_/g, "");
  if (s.startsWith(".")) s = "0" + s;
  s = s.replace(/\.(?=[eE]|$)/, ".0");
  if (!s.includes(".") && !/[eE]/.test(s)) s += ".0";
  return s;
}

/** C++ character literal for a single ASCII character. */
function charLiteral(ch: string): string {
  const escapes: Record<string, string> = { "'": "\\'", "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\0": "\\0" };
  if (escapes[ch]) return `'${escapes[ch]}'`;
  const code = ch.charCodeAt(0);
  return code >= 0x20 && code < 0x7f ? `'${ch}'` : `'\\x${code.toString(16).padStart(2, "0")}'`;
}

/** String literal argument of Serial.print: F("...") keeps it in flash instead of RAM. */
function printArg(text: string): string {
  return `F(${cStringLiteral(text)})`;
}
