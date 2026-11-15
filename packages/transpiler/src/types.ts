import type { TypeAnn } from "./ast.js";

/**
 * A C++ type as the emitter sees it.
 * `base` is the C++ spelling ("int", "unsigned long", "String", "LiquidCrystal", "auto", "void").
 */
export interface CType {
  base: string;
  /** Fixed-size array of `base` (from a list literal or `list[T]`). */
  array?: boolean;
  volatile?: boolean;
  /** Instance of an imported library class. */
  object?: boolean;
}

export const AUTO: CType = { base: "auto" };
export const VOID: CType = { base: "void" };
export const INT: CType = { base: "int" };
export const LONG: CType = { base: "long" };
export const ULONG: CType = { base: "unsigned long" };
export const FLOAT: CType = { base: "float" };
export const BOOL: CType = { base: "bool" };
export const STRING: CType = { base: "String" };

/** Integer conversion rank on AVR (int is 16 bit); floats above all integers. -1 = not numeric. */
const RANK: Record<string, number> = {
  bool: 0,
  char: 1,
  byte: 1,
  uint8_t: 1,
  int8_t: 1,
  short: 2,
  int: 2,
  int16_t: 2,
  word: 3,
  "unsigned int": 3,
  uint16_t: 3,
  long: 4,
  int32_t: 4,
  "unsigned long": 5,
  uint32_t: 5,
  float: 6,
  double: 7,
};

export function rank(t: CType): number {
  return t.array ? -1 : (RANK[t.base] ?? -1);
}

export const isNumeric = (t: CType): boolean => rank(t) >= 0;
export const isFloating = (t: CType): boolean => rank(t) >= 6;
export const isInteger = (t: CType): boolean => rank(t) >= 0 && rank(t) < 6;
export const isString = (t: CType): boolean => t.base === "String" && !t.array;
export const isAuto = (t: CType): boolean => t.base === "auto";

/** Result type of arithmetic on a and b (C's usual arithmetic conversions, at least int). */
export function arithmetic(a: CType, b: CType): CType {
  if (isAuto(a) || isAuto(b)) return AUTO;
  if (!isNumeric(a) || !isNumeric(b)) return AUTO;
  const top = rank(a) >= rank(b) ? a : b;
  return rank(top) < RANK.int ? INT : { base: top.base };
}

/** Common type of two branches / list elements; undefined when incompatible. */
export function unify(a: CType, b: CType): CType | undefined {
  if (sameType(a, b)) return a;
  if (isNumeric(a) && isNumeric(b)) return arithmetic(a, b);
  if (isAuto(a) || isAuto(b)) return AUTO;
  return undefined;
}

export function sameType(a: CType, b: CType): boolean {
  return a.base === b.base && !!a.array === !!b.array;
}

/** Element type of an array type. */
export function elementOf(t: CType): CType {
  return { base: t.base, object: t.object };
}

/** Python spellings of common types; anything else is used verbatim as a C++ type name. */
const NAMED: Record<string, string> = {
  int: "int",
  float: "float",
  bool: "bool",
  str: "String",
  String: "String",
  byte: "byte",
  long: "long",
  ulong: "unsigned long",
  uint: "unsigned int",
  char: "char",
  word: "word",
  double: "double",
};

export type AnnResult = { type: CType } | { error: string };

/** Converts a type annotation into a C++ type. */
export function typeFromAnnotation(ann: TypeAnn): AnnResult {
  if (ann.kind === "none") return { type: VOID };
  if (ann.kind === "string") {
    const text = ann.text.trim().replace(/\s+/g, " ");
    if (!/^[A-Za-z_][A-Za-z_0-9 ]*$/.test(text)) return { error: `unsupported type "${ann.text}"` };
    return { type: { base: text } };
  }
  if (ann.name === "list" || ann.name === "volatile") {
    if (ann.args.length !== 1) return { error: `${ann.name}[...] takes exactly one type, e.g. ${ann.name}[int]` };
    const inner = typeFromAnnotation(ann.args[0]);
    if ("error" in inner) return inner;
    if (inner.type.array || inner.type.base === "void") return { error: `unsupported type ${ann.name}[...]` };
    return ann.name === "list" ? { type: { ...inner.type, array: true } } : { type: { ...inner.type, volatile: true } };
  }
  if (ann.args.length > 0) return { error: `unsupported generic type ${ann.name}[...]` };
  return { type: { base: NAMED[ann.name] ?? ann.name } };
}

/** C++ spelling of a declaration `T name` (arrays as `T name[]`). */
export function declare(t: CType, name: string): string {
  const v = t.volatile ? "volatile " : "";
  return `${v}${t.base} ${name}${t.array ? "[]" : ""}`;
}

/** Return types of common Arduino core functions (everything else unknown → auto). */
export const ARDUINO_RETURN_TYPES: Record<string, CType> = {
  millis: ULONG,
  micros: ULONG,
  pulseIn: ULONG,
  pulseInLong: ULONG,
  digitalRead: INT,
  analogRead: INT,
  random: LONG,
  map: LONG,
  sqrt: FLOAT,
  sin: FLOAT,
  cos: FLOAT,
  tan: FLOAT,
  atan2: FLOAT,
  exp: FLOAT,
  log: FLOAT,
  floor: FLOAT,
  ceil: FLOAT,
  fabs: FLOAT,
  pow: FLOAT,
};
