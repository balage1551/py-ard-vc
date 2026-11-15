/*
 * Parser for the py-ard Python subset.
 * Anything not listed here is a syntax error by design.
 */
parser grammar PySubsetParser;

options {
    tokenVocab = PySubsetLexer;
}

file
    : (NEWLINE | stmt)* EOF
    ;

stmt
    : simpleStmts
    | compoundStmt
    ;

simpleStmts
    : simpleStmt (SEMI simpleStmt)* SEMI? NEWLINE
    ;

simpleStmt
    : NAME COLON typeExpr (ASSIGN expr)?        # annAssignStmt
    | expr ASSIGN expr                          # assignStmt
    | expr augAssignOp expr                     # augAssignStmt
    | expr                                      # exprStmt
    | PASS                                      # passStmt
    | BREAK                                     # breakStmt
    | CONTINUE                                  # continueStmt
    | RETURN expr?                              # returnStmt
    | GLOBAL NAME (COMMA NAME)*                 # globalStmt
    | IMPORT dottedName (COMMA dottedName)*     # importStmt
    | FROM dottedName IMPORT NAME (COMMA NAME)* # fromImportStmt
    ;

augAssignOp
    : ADD_ASSIGN | SUB_ASSIGN | MUL_ASSIGN | DIV_ASSIGN | MOD_ASSIGN | IDIV_ASSIGN
    | POWER_ASSIGN | AND_ASSIGN | OR_ASSIGN | XOR_ASSIGN | LSHIFT_ASSIGN | RSHIFT_ASSIGN
    ;

dottedName
    : NAME (DOT NAME)*
    ;

compoundStmt
    : ifStmt
    | whileStmt
    | forStmt
    | funcDef
    ;

ifStmt
    : IF expr COLON block (ELIF expr COLON block)* (ELSE COLON block)?
    ;

whileStmt
    : WHILE expr COLON block
    ;

forStmt
    : FOR NAME IN expr COLON block
    ;

funcDef
    : DEF NAME OPEN_PAREN params? CLOSE_PAREN (ARROW typeExpr)? COLON block
    ;

params
    : param (COMMA param)* COMMA?
    ;

param
    : NAME (COLON typeExpr)? (ASSIGN expr)?
    ;

block
    : simpleStmts
    | NEWLINE INDENT stmt+ DEDENT
    ;

// Type annotations: int, byte, "unsigned long", volatile[int], list[int], None
typeExpr
    : NAME (OPEN_BRACKET typeExpr (COMMA typeExpr)* CLOSE_BRACKET)?
    | STRING
    | NONE
    ;

// Precedence: an earlier alternative binds tighter (follows Python's table).
// Chained comparisons (a < b < c) parse as nested compareExpr; the AST builder flattens them.
expr
    : primary                                         # primaryExpr
    | <assoc = right> expr POWER expr                 # powerExpr
    | op = (PLUS | MINUS | TILDE) expr                # unaryExpr
    | expr op = (STAR | SLASH | IDIV | PERCENT) expr  # mulExpr
    | expr op = (PLUS | MINUS) expr                   # addExpr
    | expr op = (LSHIFT | RSHIFT) expr                # shiftExpr
    | expr AMP expr                                   # bitAndExpr
    | expr CARET expr                                 # bitXorExpr
    | expr PIPE expr                                  # bitOrExpr
    | expr op = (LT | GT | EQ | NE | LE | GE) expr    # compareExpr
    | NOT expr                                        # notExpr
    | expr AND expr                                   # andExpr
    | expr OR expr                                    # orExpr
    | <assoc = right> expr IF expr ELSE expr          # ternaryExpr
    ;

primary
    : primary DOT NAME                         # attributeRef
    | primary OPEN_PAREN args? CLOSE_PAREN     # call
    | primary OPEN_BRACKET expr CLOSE_BRACKET  # subscript
    | atom                                     # atomPrimary
    ;

args
    : arg (COMMA arg)* COMMA?
    ;

arg
    : (NAME ASSIGN)? expr
    ;

atom
    : NAME                                                    # nameAtom
    | (DEC_INTEGER | HEX_INTEGER | BIN_INTEGER)               # intAtom
    | FLOAT_NUMBER                                            # floatAtom
    | STRING+                                                 # stringAtom
    | (TRUE | FALSE)                                          # boolAtom
    | NONE                                                    # noneAtom
    | OPEN_PAREN expr CLOSE_PAREN                             # parenAtom
    | OPEN_BRACKET (expr (COMMA expr)* COMMA?)? CLOSE_BRACKET # listAtom
    ;
