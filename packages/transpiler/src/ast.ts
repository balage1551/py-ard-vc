/**
 * The transpiler's own AST: a small, typed view of the Python subset,
 * independent of the ANTLR parse tree.
 */

/** Source location: 1-based line, 0-based column, length in characters. */
export interface Loc {
  line: number;
  column: number;
  length: number;
  /** Last line of the node, when it spans several lines (e.g. a list literal written over several rows). */
  endLine?: number;
}

// ---------------------------------------------------------------- types

/** A type annotation as written: `int`, `"unsigned long"`, `volatile[int]`, `list[int]`, `None`. */
export type TypeAnn =
  | { kind: "name"; name: string; args: TypeAnn[]; loc: Loc }
  | { kind: "string"; text: string; loc: Loc }
  | { kind: "none"; loc: Loc };

// ---------------------------------------------------------------- expressions

export type BinaryOp = "+" | "-" | "*" | "/" | "//" | "%" | "**" | "<<" | ">>" | "&" | "|" | "^";
export type CompareOp = "<" | ">" | "==" | "!=" | "<=" | ">=";
export type UnaryOp = "+" | "-" | "~" | "not";

/** Part of an f-string: literal text or an embedded expression. */
export type FStringPart = { kind: "text"; value: string } | { kind: "expr"; expr: Expr; spec?: string };

export type Expr =
  | { kind: "Name"; id: string; loc: Loc }
  | { kind: "Int"; value: bigint; raw: string; loc: Loc }
  | { kind: "Float"; raw: string; loc: Loc }
  | { kind: "Str"; value: string; loc: Loc }
  | { kind: "FString"; parts: FStringPart[]; loc: Loc }
  | { kind: "Bool"; value: boolean; loc: Loc }
  | { kind: "None"; loc: Loc }
  | { kind: "List"; elts: Expr[]; loc: Loc }
  | { kind: "Unary"; op: UnaryOp; operand: Expr; loc: Loc }
  | { kind: "Binary"; op: BinaryOp; left: Expr; right: Expr; loc: Loc }
  /** `a < b <= c` → ops ["<", "<="], operands [a, b, c]. */
  | { kind: "Compare"; ops: CompareOp[]; operands: Expr[]; loc: Loc }
  | { kind: "BoolOp"; op: "and" | "or"; left: Expr; right: Expr; loc: Loc }
  | { kind: "IfExp"; test: Expr; body: Expr; orelse: Expr; loc: Loc }
  | { kind: "Call"; func: Expr; args: Expr[]; keywords: Keyword[]; loc: Loc }
  | { kind: "Attribute"; value: Expr; attr: string; loc: Loc }
  | { kind: "Subscript"; value: Expr; index: Expr; loc: Loc };

export interface Keyword {
  name: string;
  value: Expr;
  loc: Loc;
}

// ---------------------------------------------------------------- statements

export type AugOp = "+=" | "-=" | "*=" | "/=" | "%=" | "//=" | "**=" | "&=" | "|=" | "^=" | "<<=" | ">>=";

export interface Param {
  name: string;
  annotation?: TypeAnn;
  default?: Expr;
  loc: Loc;
}

export type Stmt =
  | { kind: "Import"; modules: string[]; loc: Loc }
  | { kind: "FromImport"; module: string; names: string[]; loc: Loc }
  | { kind: "Assign"; target: Expr; value: Expr; loc: Loc }
  | { kind: "AnnAssign"; target: string; annotation: TypeAnn; value?: Expr; loc: Loc }
  | { kind: "AugAssign"; target: Expr; op: AugOp; value: Expr; loc: Loc }
  | { kind: "ExprStmt"; expr: Expr; loc: Loc }
  | { kind: "Pass"; loc: Loc }
  | { kind: "Break"; loc: Loc }
  | { kind: "Continue"; loc: Loc }
  | { kind: "Return"; value?: Expr; loc: Loc }
  | { kind: "Global"; names: string[]; loc: Loc }
  /** `elif` is an If nested as the only statement of `orelse`, marked `isElif`. */
  | { kind: "If"; test: Expr; body: Stmt[]; orelse: Stmt[]; isElif: boolean; loc: Loc }
  | { kind: "While"; test: Expr; body: Stmt[]; loc: Loc }
  | { kind: "For"; target: string; targetLoc: Loc; iter: Expr; body: Stmt[]; loc: Loc }
  | { kind: "FunctionDef"; name: string; params: Param[]; returns?: TypeAnn; body: Stmt[]; loc: Loc };

export interface Module {
  body: Stmt[];
}
