import { readdirSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "../src/index.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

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
  const invalid: Record<string, string> = {
    class: "class Foo:\n    pass\n",
    "try/except": "try:\n    x()\nexcept:\n    pass\n",
    lambda: "f = lambda x: x\n",
    "list comprehension": "a = [x for x in b]\n",
    dict: "d = {1: 2}\n",
    "tuple / multiple assignment": "a, b = 1, 2\n",
    slicing: "a = b[1:2]\n",
    "*args": "def f(*args):\n    pass\n",
    "missing colon": "if x\n    y()\n",
    "missing indented block": "def f():\nx = 1\n",
    "unexpected indent": "x = 1\n    y = 2\n",
  };

  for (const [name, source] of Object.entries(invalid)) {
    it(name, () => {
      expect(errorsOf(source).length).toBeGreaterThan(0);
    });
  }

  it("reports a 1-based line and the offending token", () => {
    const [d] = parse("x = 1\ny = = 2\n").diagnostics;
    expect(d).toMatchObject({ line: 2, column: 4, length: 1, severity: "error", source: "syntax" });
  });
});

describe("parse: examples-py", () => {
  const dir = path.join(repoRoot, "examples-py");
  const files = walk(dir).filter((f) => f.endsWith(".py"));

  it("has at least one example", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(path.relative(dir, file).replace(/\\/g, "/"), () => {
      expect(errorsOf(readFileSync(file, "utf8"))).toEqual([]);
    });
  }
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
