/*
 * Lexer for the py-ard Python subset.
 *
 * INDENT / DEDENT are not matched by any rule: PySubsetLexerBase turns NEWLINE tokens
 * (whose text carries the following line's indentation) into NEWLINE / INDENT / DEDENT,
 * drops blank and comment-only lines and ignores newlines inside (), [] and {}.
 */
lexer grammar PySubsetLexer;

options {
    superClass = PySubsetLexerBase;
}

tokens {
    INDENT,
    DEDENT
}

@header {
import { PySubsetLexerBase } from "../parser/PySubsetLexerBase.js";
}

// ---- keywords (supported) ----
DEF      : 'def';
RETURN   : 'return';
IF       : 'if';
ELIF     : 'elif';
ELSE     : 'else';
WHILE    : 'while';
FOR      : 'for';
IN       : 'in';
BREAK    : 'break';
CONTINUE : 'continue';
PASS     : 'pass';
GLOBAL   : 'global';
IMPORT   : 'import';
FROM     : 'from';
AND      : 'and';
OR       : 'or';
NOT      : 'not';
TRUE     : 'True';
FALSE    : 'False';
NONE     : 'None';

// ---- keywords of unsupported features: lexed as keywords so they never become NAMEs ----
UNSUPPORTED_KEYWORD
    : 'class' | 'try' | 'except' | 'finally' | 'raise' | 'with' | 'as' | 'lambda'
    | 'yield' | 'async' | 'await' | 'del' | 'assert' | 'nonlocal' | 'is'
    ;

// ---- literals ----
STRING
    : [fF]? (SHORT_STRING | LONG_STRING)
    ;

FLOAT_NUMBER
    : DIGITS '.' DIGITS? EXPONENT?
    | '.' DIGITS EXPONENT?
    | DIGITS EXPONENT
    ;

HEX_INTEGER : '0' [xX] [0-9a-fA-F] [0-9a-fA-F_]*;
BIN_INTEGER : '0' [bB] [01] [01_]*;
DEC_INTEGER : DIGITS;

NAME : [a-zA-Z_] [a-zA-Z_0-9]*;

// ---- brackets (tracked by the base class for implicit line joining) ----
OPEN_PAREN    : '(';
CLOSE_PAREN   : ')';
OPEN_BRACKET  : '[';
CLOSE_BRACKET : ']';
OPEN_BRACE    : '{';
CLOSE_BRACE   : '}';

// ---- operators / delimiters ----
POWER_ASSIGN   : '**=';
IDIV_ASSIGN    : '//=';
LSHIFT_ASSIGN  : '<<=';
RSHIFT_ASSIGN  : '>>=';
ADD_ASSIGN     : '+=';
SUB_ASSIGN     : '-=';
MUL_ASSIGN     : '*=';
DIV_ASSIGN     : '/=';
MOD_ASSIGN     : '%=';
AND_ASSIGN     : '&=';
OR_ASSIGN      : '|=';
XOR_ASSIGN     : '^=';
ARROW          : '->';
POWER          : '**';
IDIV           : '//';
LSHIFT         : '<<';
RSHIFT         : '>>';
EQ             : '==';
NE             : '!=';
LE             : '<=';
GE             : '>=';
LT             : '<';
GT             : '>';
ASSIGN         : '=';
PLUS           : '+';
MINUS          : '-';
STAR           : '*';
SLASH          : '/';
PERCENT        : '%';
AMP            : '&';
PIPE           : '|';
CARET          : '^';
TILDE          : '~';
DOT            : '.';
COMMA          : ',';
COLON          : ':';
SEMI           : ';';
AT             : '@';

// ---- layout ----
// The text includes the indentation of the following line; the base class uses it.
NEWLINE : ('\r'? '\n' | '\r') [ \t\f]*;

LINE_JOIN : '\\' [ \t]* ('\r'? '\n' | '\r') -> skip;
WS        : [ \t\f]+ -> skip;
// Hidden, not skipped: PySubsetLexerBase collects comments (carried into the C++) and drops them from the stream.
COMMENT   : '#' ~[\r\n]* -> channel(HIDDEN);

// Anything else becomes a single error token so the parser reports it cleanly.
ERROR_CHAR : .;

fragment DIGITS   : [0-9] [0-9_]*;
fragment EXPONENT : [eE] [+-]? DIGITS;

fragment SHORT_STRING
    : '"' ('\\' . | ~[\\\r\n"])* '"'
    | '\'' ('\\' . | ~[\\\r\n'])* '\''
    ;

fragment LONG_STRING
    : '"""' ('\\' . | .)*? '"""'
    | '\'\'\'' ('\\' . | .)*? '\'\'\''
    ;
