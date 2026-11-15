import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "../src/index.js";
import { examplesPy, repoRoot } from "./examples.js";

function errorsOf(source: string): string[] {
  return parse(source).diagnostics.map((d) => `${d.line}:${d.column} ${d.message}`);
}

describe("parse: supported subset", () => {
  const valid: Record<string, string> = {
    "reference example (lcd_counter)": [
      "from LiquidCrystal import LiquidCrystal",
      "",
      "lcd = LiquidCrystal(12, 11, 5, 4, 3, 2)",
      "counter = 0",
      "",
      "def setup():",
      "    lcd.begin(16, 2)",
      "    pinMode(13, OUTPUT)",
      "",
      "def loop():",
      "    global counter",
      "    lcd.setCursor(0, 1)",
      "    lcd.print(counter)",
      "    if counter % 2 == 0:",
      "        digitalWrite(13, HIGH)",
      "    else:",
      "        digitalWrite(13, LOW)",
      "    counter += 1",
      "    delay(1000)",
      "",
    ].join("\n"),
    annotations: 'x: byte = 0\nt: "unsigned long" = 0\nflag: volatile[int] = 0\n',
    "typed function": "def read(pin: int, scale: float = 1.0) -> float:\n    return analogRead(pin) * scale\n",
    "if/elif/else, while, for range": [
      "def loop():",
      "    i = 0",
      "    while i < 10:",
      "        if i == 3:",
      "            i += 2",
      "            continue",
      "        elif i > 8 and not done:",
      "            break",
      "        else:",
      "            pass",
      "        i += 1",
      "    for k in range(0, 10, 2):",
      "        print(k)",
      "",
    ].join("\n"),
    "expressions": "y = -x ** 2 + (a // b) % c << 1 | m & ~n ^ 3\nz = a if a < b <= c else b\nw = arr[i].value\n",
    "lists": "pins = [2, 3, 4,]\nempty: list[int] = []\n",
    "one-line block and semicolons": "if a: b(); c()\nx = 1; y = 2\n",
    "keyword arguments": "print(x, end='')\n",
    "imports": "import Servo\nimport Wire, SPI\nfrom DHT import DHT, DHT11\n",
  };

  for (const [name, source] of Object.entries(valid)) {
    it(name, () => {
      expect(errorsOf(source)).toEqual([]);
    });
  }
});

describe("parse: rejected syntax", () => {
  // [source, the single expected message] — only the first syntax error is reported, in plain words
  const invalid: Record<string, [string, string]> = {
    class: ["class Foo:\n    pass\n", "1:0 classes are not supported by py-ard; use functions and module-level variables"],
    "try/except": ["try:\n    x()\nexcept:\n    pass\n", "1:0 exceptions (try/except) are not supported by py-ard"],
    lambda: ["f = lambda x: x\n", "1:4 lambda is not supported by py-ard; define a function with def"],
    "list comprehension": ["a = [x for x in b]\n", "1:7 list comprehensions are not supported by py-ard; use a for loop"],
    dict: ["d = {1: 2}\n", "1:4 dicts and sets ({...}) are not supported by py-ard; use a list or separate variables"],
    "tuple / multiple assignment": ["a, b = 1, 2\n", "1:1 tuples and multiple assignment (a, b = 1, 2) are not supported by py-ard; use one assignment per line"],
    slicing: ["a = b[1:2]\n", "1:7 slicing (a[1:3]) is not supported by py-ard; index single elements"],
    is: ["if a is None:\n    pass\n", "1:5 'is' is not supported by py-ard; compare with == or != instead"],
    "*args": ["def f(*args):\n    pass\n", "1:6 unexpected '*'; expected a name or ')'"],
    "missing colon (def)": ["def setup()\n    pass\n", "1:11 missing ':' at the end of the line"],
    "missing colon (if)": ["if x\n    y()\n", "1:4 missing ':' at the end of the line"],
    "missing indented block": ["def f():\nx = 1\n", "2:0 expected an indented block after the line ending with ':'"],
    "unexpected indent": ["x = 1\n    y = 2\n", "2:0 unexpected indentation"],
    "unindent mismatch": ["def f():\n    if a:\n        b()\n      c()\n", "4:6 unindent does not match any outer indentation level"],
    "unclosed paren": ["def loop():\n    print(x\n    y = 1\n", "3:4 '(' is never closed — a ')' is missing"],
    "else without if": ["def f():\n    else:\n        pass\n", "2:4 'else' without a matching 'if' (check the indentation)"],
    "stray character": ["x = 1 $ 2\n", "1:6 unexpected character '$'"],
    "unterminated string": ['x = "abc\n', "1:4 unterminated string: the closing quote is missing"],
  };

  for (const [name, [source, message]] of Object.entries(invalid)) {
    it(name, () => {
      expect(errorsOf(source)).toEqual([message]);
    });
  }

  it("reports a 1-based line and the offending token", () => {
    const [d] = parse("x = 1\ny = = 2\n").diagnostics;
    expect(d).toMatchObject({ line: 2, column: 4, length: 1, severity: "error", source: "syntax" });
  });
});

describe("parse: examples-py", () => {
  const dir = path.join(repoRoot, "examples-py");
  const files = examplesPy();

  it("has at least one example", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(path.relative(dir, file).replace(/\\/g, "/"), () => {
      expect(errorsOf(readFileSync(file, "utf8"))).toEqual([]);
    });
  }
});

