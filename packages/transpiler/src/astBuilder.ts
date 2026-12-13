import { CharStream, CommonTokenStream, ParserRuleContext, Token, type TerminalNode } from "antlr4ng";
import type { AugOp, BinaryOp, CompareOp, Expr, FStringPart, Keyword, Loc, Module, Param, Stmt, TypeAnn, UnaryOp } from "./ast.js";
import type { Diagnostic } from "./diagnostics.js";
import { PySubsetLexer } from "./generated/PySubsetLexer.js";
import * as P from "./generated/PySubsetParser.js";
import { decodeEscapes, splitFString, splitStringToken } from "./strings.js";

/**
 * Converts a syntactically valid parse tree into the AST.
 * Call only when parsing reported no errors (the tree then has no missing nodes).
 */
export function buildModule(tree: P.FileContext, diagnostics: Diagnostic[]): Module {
  return new AstBuilder(diagnostics).module(tree);
}

export function locOf(ctx: ParserRuleContext | TerminalNode | Token): Loc {
  if ("symbol" in ctx) return tokenLoc(ctx.symbol);
  if (!(ctx instanceof ParserRuleContext)) return tokenLoc(ctx);
  const start = ctx.start!;
  const stop = ctx.stop ?? start;
  const sameLine = stop.line === start.line && stop.stop >= start.start;
  const loc: Loc = { line: start.line, column: start.column, length: sameLine ? stop.stop - start.start + 1 : tokenLength(start) };
  if (stop.line > start.line) loc.endLine = stop.line;
  return loc;
}

function tokenLoc(t: Token): Loc {
  return { line: t.line, column: t.column, length: tokenLength(t) };
}

function tokenLength(t: Token): number {
  return Math.max(1, t.stop - t.start + 1);
}

class AstBuilder {
  constructor(private readonly diagnostics: Diagnostic[]) {}

  module(ctx: P.FileContext): Module {
    return { body: ctx.stmt().flatMap((s) => this.stmt(s)) };
  }

  // ------------------------------------------------------------ statements

  private stmt(ctx: P.StmtContext): Stmt[] {
    const simple = ctx.simpleStmts();
    if (simple) return this.simpleStmts(simple);
    return [this.compound(ctx.compoundStmt()!)];
  }

  private simpleStmts(ctx: P.SimpleStmtsContext): Stmt[] {
    return ctx.simpleStmt().map((s) => this.simpleStmt(s));
  }

  private block(ctx: P.BlockContext): Stmt[] {
    const simple = ctx.simpleStmts();
    if (simple) return this.simpleStmts(simple);
    return ctx.stmt().flatMap((s) => this.stmt(s));
  }

  private simpleStmt(ctx: P.SimpleStmtContext): Stmt {
    const loc = locOf(ctx);
    if (ctx instanceof P.AnnAssignStmtContext) {
      const value = ctx.expr();
      return { kind: "AnnAssign", target: ctx.NAME().getText(), annotation: this.typeExpr(ctx.typeExpr()), value: value ? this.expr(value) : undefined, loc };
    }
    if (ctx instanceof P.AssignStmtContext) {
      return { kind: "Assign", target: this.expr(ctx.expr(0)!), value: this.expr(ctx.expr(1)!), loc };
    }
    if (ctx instanceof P.AugAssignStmtContext) {
      return { kind: "AugAssign", target: this.expr(ctx.expr(0)!), op: ctx.augAssignOp().getText() as AugOp, value: this.expr(ctx.expr(1)!), loc };
    }
    if (ctx instanceof P.ExprStmtContext) return { kind: "ExprStmt", expr: this.expr(ctx.expr()), loc };
    if (ctx instanceof P.PassStmtContext) return { kind: "Pass", loc };
    if (ctx instanceof P.BreakStmtContext) return { kind: "Break", loc };
    if (ctx instanceof P.ContinueStmtContext) return { kind: "Continue", loc };
    if (ctx instanceof P.ReturnStmtContext) {
      const value = ctx.expr();
      return { kind: "Return", value: value ? this.expr(value) : undefined, loc };
    }
    if (ctx instanceof P.GlobalStmtContext) return { kind: "Global", names: ctx.NAME().map((n) => n.getText()), loc };
    if (ctx instanceof P.ImportStmtContext) return { kind: "Import", modules: ctx.dottedName().map((d) => d.getText()), loc };
    if (ctx instanceof P.FromImportStmtContext) {
      return { kind: "FromImport", module: ctx.dottedName().getText(), names: ctx.NAME().map((n) => n.getText()), loc };
    }
    throw new Error(`unhandled statement ${ctx.constructor.name}`);
  }

  private compound(ctx: P.CompoundStmtContext): Stmt {
    const ifStmt = ctx.ifStmt();
    if (ifStmt) return this.ifStmt(ifStmt);
    const whileStmt = ctx.whileStmt();
    if (whileStmt) {
      return { kind: "While", test: this.expr(whileStmt.expr()), body: this.block(whileStmt.block()), loc: locOf(whileStmt.WHILE()) };
    }
    const forStmt = ctx.forStmt();
    if (forStmt) {
      return {
        kind: "For",
        target: forStmt.NAME().getText(),
        targetLoc: locOf(forStmt.NAME()),
        iter: this.expr(forStmt.expr()),
        body: this.block(forStmt.block()),
        loc: locOf(forStmt.FOR()),
      };
    }
    const def = ctx.funcDef()!;
    const returns = def.typeExpr();
    return {
      kind: "FunctionDef",
      name: def.NAME().getText(),
      params: (def.params()?.param() ?? []).map((p) => this.param(p)),
      returns: returns ? this.typeExpr(returns) : undefined,
      body: this.block(def.block()),
      loc: locOf(def.NAME()),
    };
  }

  private ifStmt(ctx: P.IfStmtContext): Stmt {
    const tests = ctx.expr();
    const blocks = ctx.block();
    const keywords = [ctx.IF(), ...ctx.ELIF()];
    let orelse: Stmt[] = blocks.length > tests.length ? this.block(blocks[blocks.length - 1]) : [];
    for (let i = tests.length - 1; i >= 0; i--) {
      const node: Stmt = { kind: "If", test: this.expr(tests[i]), body: this.block(blocks[i]), orelse, isElif: i > 0, loc: locOf(keywords[i]) };
      orelse = [node];
    }
    return orelse[0];
  }

  private param(ctx: P.ParamContext): Param {
    const ann = ctx.typeExpr();
    const def = ctx.expr();
    return { name: ctx.NAME().getText(), annotation: ann ? this.typeExpr(ann) : undefined, default: def ? this.expr(def) : undefined, loc: locOf(ctx) };
  }

  private typeExpr(ctx: P.TypeExprContext): TypeAnn {
    const loc = locOf(ctx);
    const str = ctx.STRING();
    if (str) return { kind: "string", text: decodeEscapes(splitStringToken(str.getText()).body), loc };
    if (ctx.NONE()) return { kind: "none", loc };
    return { kind: "name", name: ctx.NAME()!.getText(), args: ctx.typeExpr().map((t) => this.typeExpr(t)), loc };
  }

  // ------------------------------------------------------------ expressions

  expr(ctx: P.ExprContext): Expr {
    const loc = locOf(ctx);
    if (ctx instanceof P.PrimaryExprContext) return this.primary(ctx.primary());
    if (ctx instanceof P.PowerExprContext) return this.binary("**", ctx.expr(0)!, ctx.expr(1)!, loc);
    if (ctx instanceof P.UnaryExprContext) return { kind: "Unary", op: ctx._op!.text as UnaryOp, operand: this.expr(ctx.expr()), loc };
    if (ctx instanceof P.NotExprContext) return { kind: "Unary", op: "not", operand: this.expr(ctx.expr()), loc };
    if (ctx instanceof P.MulExprContext || ctx instanceof P.AddExprContext || ctx instanceof P.ShiftExprContext) {
      return this.binary(ctx._op!.text as BinaryOp, ctx.expr(0)!, ctx.expr(1)!, loc);
    }
    if (ctx instanceof P.BitAndExprContext) return this.binary("&", ctx.expr(0)!, ctx.expr(1)!, loc);
    if (ctx instanceof P.BitXorExprContext) return this.binary("^", ctx.expr(0)!, ctx.expr(1)!, loc);
    if (ctx instanceof P.BitOrExprContext) return this.binary("|", ctx.expr(0)!, ctx.expr(1)!, loc);
    if (ctx instanceof P.CompareExprContext) {
      // Left-recursive parse gives ((a < b) < c); Python means a < b and b < c.
      const leftCtx = ctx.expr(0)!;
      const op = ctx._op!.text as CompareOp;
      const right = this.expr(ctx.expr(1)!);
      if (leftCtx instanceof P.CompareExprContext) {
        const left = this.expr(leftCtx);
        if (left.kind === "Compare") return { kind: "Compare", ops: [...left.ops, op], operands: [...left.operands, right], loc };
      }
      return { kind: "Compare", ops: [op], operands: [this.expr(leftCtx), right], loc };
    }
    if (ctx instanceof P.AndExprContext) return { kind: "BoolOp", op: "and", left: this.expr(ctx.expr(0)!), right: this.expr(ctx.expr(1)!), loc };
    if (ctx instanceof P.OrExprContext) return { kind: "BoolOp", op: "or", left: this.expr(ctx.expr(0)!), right: this.expr(ctx.expr(1)!), loc };
    if (ctx instanceof P.TernaryExprContext) {
      return { kind: "IfExp", body: this.expr(ctx.expr(0)!), test: this.expr(ctx.expr(1)!), orelse: this.expr(ctx.expr(2)!), loc };
    }
    throw new Error(`unhandled expression ${ctx.constructor.name}`);
  }

  private binary(op: BinaryOp, l: P.ExprContext, r: P.ExprContext, loc: Loc): Expr {
    return { kind: "Binary", op, left: this.expr(l), right: this.expr(r), loc };
  }

  private primary(ctx: P.PrimaryContext): Expr {
    const loc = locOf(ctx);
    if (ctx instanceof P.AtomPrimaryContext) return this.atom(ctx.atom());
    if (ctx instanceof P.AttributeRefContext) return { kind: "Attribute", value: this.primary(ctx.primary()), attr: ctx.NAME().getText(), loc };
    if (ctx instanceof P.SubscriptContext) return { kind: "Subscript", value: this.primary(ctx.primary()), index: this.expr(ctx.expr()), loc };
    if (ctx instanceof P.CallContext) {
      const args: Expr[] = [];
      const keywords: Keyword[] = [];
      for (const a of ctx.args()?.arg() ?? []) {
        const name = a.NAME();
        if (name) {
          keywords.push({ name: name.getText(), value: this.expr(a.expr()), loc: locOf(a) });
        } else {
          if (keywords.length > 0) this.error(locOf(a), "positional argument follows keyword argument");
          args.push(this.expr(a.expr()));
        }
      }
      return { kind: "Call", func: this.primary(ctx.primary()), args, keywords, loc };
    }
    throw new Error(`unhandled primary ${ctx.constructor.name}`);
  }

  private atom(ctx: P.AtomContext): Expr {
    const loc = locOf(ctx);
    if (ctx instanceof P.NameAtomContext) return { kind: "Name", id: ctx.getText(), loc };
    if (ctx instanceof P.IntAtomContext) {
      const raw = ctx.getText();
      return { kind: "Int", value: BigInt(raw.replace(/_/g, "")), raw, loc };
    }
    if (ctx instanceof P.FloatAtomContext) return { kind: "Float", raw: ctx.getText(), loc };
    if (ctx instanceof P.BoolAtomContext) return { kind: "Bool", value: ctx.TRUE() !== null, loc };
    if (ctx instanceof P.NoneAtomContext) return { kind: "None", loc };
    if (ctx instanceof P.ParenAtomContext) return this.expr(ctx.expr());
    if (ctx instanceof P.ListAtomContext) return { kind: "List", elts: ctx.expr().map((e) => this.expr(e)), loc };
    if (ctx instanceof P.StringAtomContext) return this.strings(ctx.STRING(), loc);
    throw new Error(`unhandled atom ${ctx.constructor.name}`);
  }

  /** Adjacent literals concatenate ("a" "b"); any f-part makes the whole an FString. */
  private strings(tokens: TerminalNode[], loc: Loc): Expr {
    const parts: FStringPart[] = [];
    let anyF = false;
    for (const t of tokens) {
      const { body, isF } = splitStringToken(t.getText());
      if (!isF) {
        parts.push({ kind: "text", value: decodeEscapes(body) });
        continue;
      }
      anyF = true;
      try {
        for (const p of splitFString(body)) {
          if (p.kind === "text") parts.push(p);
          else parts.push({ kind: "expr", expr: this.embeddedExpr(p.source, locOf(t)), ...(p.spec !== undefined ? { spec: p.spec } : {}) });
        }
      } catch (e) {
        this.error(locOf(t), (e as Error).message);
      }
    }
    if (!anyF) return { kind: "Str", value: parts.map((p) => (p.kind === "text" ? p.value : "")).join(""), loc };
    return { kind: "FString", parts, loc };
  }

  /** Parses an f-string `{expression}`; problems are reported at the string's location. */
  private embeddedExpr(source: string, loc: Loc): Expr {
    const lexer = new PySubsetLexer(CharStream.fromString(source.trim()));
    const parser = new P.PySubsetParser(new CommonTokenStream(lexer));
    let failed = false;
    const listener = {
      syntaxError: () => { failed = true; },
      reportAmbiguity: () => {},
      reportAttemptingFullContext: () => {},
      reportContextSensitivity: () => {},
    };
    lexer.removeErrorListeners();
    parser.removeErrorListeners();
    lexer.addErrorListener(listener);
    parser.addErrorListener(listener);
    const ctx = parser.expr();
    // The lexer appends NEWLINE at EOF; anything else left over is an error.
    const next = parser.tokenStream.LT(1);
    if (failed || (next && next.type !== Token.EOF && next.type !== PySubsetLexer.NEWLINE)) {
      this.error(loc, `invalid expression in f-string: {${source}}`);
      return { kind: "Name", id: "__error__", loc };
    }
    return this.withLoc(this.expr(ctx), loc);
  }

  /** Embedded expressions get the location of the enclosing string. */
  private withLoc(e: Expr, loc: Loc): Expr {
    const walk = (n: unknown): void => {
      if (n && typeof n === "object") {
        if ("loc" in n) (n as { loc: Loc }).loc = loc;
        for (const v of Object.values(n)) if (v && typeof v === "object") walk(v);
      }
    };
    walk(e);
    return e;
  }

  private error(loc: Loc, message: string): void {
    this.diagnostics.push({ severity: "error", ...loc, message, source: "semantic" });
  }
}
