# py-ard — Python-subset → Arduino C++ transpiler + VS Code extension

Target location: `C:\balage\git\py2ard` (Windows). Environment validated 2026-11-15 — see "Environment (validated)" at the end.
Owner background: strong in JS/TS, Java, Kotlin, ANTLR. Not a Python developer.

## Goal

Write Arduino sketches in a small Python subset, transpile them to `.ino`, and
compile/upload with arduino-cli — all from VS Code. External Arduino libraries
(LiquidCrystal, Servo, Wire, DHT, Adafruit_*, …) must work without per-library code.

## Tech decisions

- **Source files are `*.ard.py`** (decided 2026-11-15). Still `.py`, so VS Code/Pylance treat them as Python
  (highlighting, autocomplete, stubs), but the extension acts only on `*.ard.py` — ordinary Python files in the same
  workspace are never checked or transpiled. Sketch name = file name without `.ard.py`. (A separate `.apy` extension
  was rejected: it would lose Pylance.) Arduino API stubs for Pylance: a `__builtins__.pyi` at the workspace root makes
  `pinMode`, `HIGH`, `Serial` known without imports.

- **Language:** TypeScript everywhere (VS Code extensions are TS-native).
- **Parser:** ANTLR4 with a **custom subset grammar** (not the full grammars-v4 Python3).
  Unsupported syntax fails at parse time with clean errors.
  - Runtime: `antlr4ng` (TS-native runtime).
  - Generator: `antlr-ng` (TS port of the tool, no Java needed). **Decided: pure TS, no Java jar.**
    Command: `antlr-ng -Dlanguage=TypeScript -v -o src/generated Grammar.g4` (`-v` also generates the visitor).
  - INDENT/DEDENT: custom lexer base class; logic can be adapted from grammars-v4 `python/python3/TypeScript/PythonLexerBase.ts`.
- **Monorepo** (npm workspaces):
  ```
  packages/
    transpiler/   # pure TS, no vscode imports: grammar, AST, type inference, emitter, CLI
    vscode-ext/   # commands, diagnostics, arduino-cli integration
  examples-c/     # original Elegoo kit lessons (C++ reference, untouched)
  examples-py/    # Python ports, same tree as examples-c (see below)
  libs/           # library zips from the kit
  ```
- **examples-py layout** mirrors `examples-c` 1:1, so lessons can be ported one by one and diffed side by side:
  ```
  examples-c/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ino    # original
  examples-py/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ard.py  # hand-written port
  examples-py/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ino   # transpiler output (committed)
  ```
  The sketch folder already matches the file stem, so the generated `.ino` goes **next to the source** and the folder
  is directly a valid arduino-cli sketch (arduino-cli ignores `.ard.py` files). Don't use names like `X.expected.ino`
  in a sketch folder — every `*.ino` there gets compiled.
- **Tests:** vitest on the transpiler; golden-file tests: for every `examples-py/**/X/X.ard.py`, transpile and compare with
  the committed `X/X.ino` (snapshot style; `--update` rewrites them, review in git diff);
  integration test that runs `arduino-cli compile --fqbn arduino:avr:uno` on every `examples-py` sketch folder.
  The `examples-c` original is the behavioural reference (compare on hardware), not a textual one.
- Extra hand-written examples that aren't kit lessons (e.g. `lcd_counter`) go under `examples-py/Extra/<Name>/<Name>.ard.py`.

## Transpiler design

Pipeline: parse (ANTLR) → build own AST → semantic check + type inference → emit C++.

### Library pass-through (the key trick)
- `from LiquidCrystal import LiquidCrystal` / `import Servo` → `#include <LiquidCrystal.h>` / `#include <Servo.h>`
- Override map for libs whose header ≠ module name (configurable in settings).
- `lcd = LiquidCrystal(12, 11, 5, 4, 3, 2)` at module level → `LiquidCrystal lcd(12, 11, 5, 4, 3, 2);`
  (a call to an imported class name = object construction).
- Unknown identifiers, method calls and constants (`HIGH`, `OUTPUT`, `A0`, `Serial`, `millis`, `lcd.print`)
  are emitted verbatim; the C++ compiler validates them.

### Types
1. Inference from literals: `5`→`int`, `1.5`→`float`, `"x"`→`String`, `True`→`bool`.
2. Annotations for everything else / Arduino types: `x: byte = 0`, `t: "unsigned long" = 0`,
   `def read(pin: int) -> float:`. Function parameters **require** annotations.
   Return type: annotation, else inferred from `return` expressions, else `void`.
3. Fallback: `auto` (C++11, supported by avr-gcc) — e.g. `t = millis()`, library return values.
- Module-level names never reassigned and initialised by a literal → `const` (e.g. `LED = 13` → `const int LED = 13;`).
- Possibly a `volatile` marker for ISR-shared globals (e.g. annotation `volatile[int]`).

### Supported subset
| Supported | Needs translation work | Rejected with clear error |
|---|---|---|
| `if/elif/else`, `while`, `break`, `continue`, `pass` | `for i in range(a, b, step)` → C `for` | classes (maybe simple ones later) |
| `def`, `return`, `global` | fixed-size lists → C arrays; `for x in arr` | dicts, sets, `append`/growth |
| arithmetic, comparisons, `and/or/not` | `//`, `%`, `**`→`pow`, `/` float semantics | exceptions, `with`, generators |
| `True/False/None` | f-strings → `String` concatenation | comprehensions, lambdas, closures |
| augmented assignment `+=` etc. | `print(...)` → `Serial.print/println` | `*args`, slicing, multiple return |

Gotchas to handle/document: int division, negative `%`/`//` semantics differ, 16-bit `int` on AVR overflow,
chained comparisons (`a < b < c`), string literal escaping.

### Source mapping
Emit `#line N "path/to/file.ard.py"` before each statement so gcc errors report Python lines.
**Use forward slashes in the path** (backslashes are escape sequences in a C string literal) — critical on Windows.
**Verified:** arduino-cli keeps user `#line` directives; gcc reports `C:/…/file.py:9:3: error: …` (paths with spaces OK).
The column is the C++ column, not the Python one — map the line only, or emit code so columns line up.

**Verified: the emitter must write its own function prototypes.** Arduino's auto-prototype generation breaks
as soon as `#line` directives (or trailing-return `auto` functions) are present (`'blink' was not declared in this scope`).
Emit `#include <Arduino.h>` plus a prototype for every `def` before the first `#line`; with that everything compiles
(including `auto` locals and `auto f() -> int`).

Compiler-output regex must cope with Windows drive letters: `^(.+?):(\d+):(\d+): (error|warning|note): (.*)$`
(without `#line` the reported path is the backslashed `.ino` path).

## VS Code extension features (in priority order)
1. **Transpile** command + optional on-save. Output rule (sketch folder must match file name):
   if the source already sits in a folder named like the sketch (`X/X.ard.py`, the `examples-py` layout) → `X/X.ino`
   beside it; otherwise `foo.ard.py` → `foo/foo.ino`. The extension only acts on `*.ard.py` files.
2. **Diagnostics**: ANTLR syntax errors + semantic errors → `vscode.Diagnostic` squiggles in the `.ard.py` file.
3. **arduino-cli integration**:
   - `arduino-cli compile --fqbn <fqbn> <dir>`; parse gcc output (`file.py:line:col: error:`) → diagnostics.
   - `arduino-cli upload -p <port> --fqbn <fqbn> <dir>`.
   - Board/port picker in status bar from `arduino-cli board list --format json`.
   - `arduino-cli lib install <Lib>` offered for missing imports.
   - Serial monitor via `arduino-cli monitor -p <port>` in an integrated terminal.
   - Settings: `arduinoCliPath`, `fqbn`, `port`, `headerOverrides`, `transpileOnSave`.
4. **`arduino.pyi` stub** for the Arduino core API, so Pylance gives autocomplete and doesn't flag
   `digitalWrite`, `HIGH`, `Serial` as undefined. For third-party libs: document silencing undefined-name warnings.
5. Later: test loading the `.vsix` into Arduino IDE 2.x (Theia-based; `%USERPROFILE%\.arduinoIDE\plugins`).

## Milestones / effort
| Step | Estimate |
|---|---|
| Monorepo scaffold, subset grammar + INDENT/DEDENT lexer | 1–2 days |
| AST, type inference, C++ emitter, golden tests | 1–1.5 weeks |
| CLI (`py-ard foo.ard.py`) | ½ day |
| Extension: command + diagnostics | 2–3 days |
| arduino-cli compile/upload/board picker + `#line` mapping | 2–4 days |
| `arduino.pyi` stubs | 1 day |

First vertical slice to aim for: `examples-py/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ard.py` (already written)
→ `.ino` that compiles and behaves like the original on the UNO; then `examples-py/Extra/lcd_counter/lcd_counter.ard.py`
(library pass-through) and `Lesson 22 LCD Display`.

## Reference example
```python
from LiquidCrystal import LiquidCrystal

lcd = LiquidCrystal(12, 11, 5, 4, 3, 2)
counter = 0

def setup():
    lcd.begin(16, 2)
    pinMode(13, OUTPUT)

def loop():
    global counter
    lcd.setCursor(0, 1)
    lcd.print(counter)
    if counter % 2 == 0:
        digitalWrite(13, HIGH)
    else:
        digitalWrite(13, LOW)
    counter += 1
    delay(1000)
```
→
```cpp
#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
int counter = 0;

void setup() {
  lcd.begin(16, 2);
  pinMode(13, OUTPUT);
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print(counter);
  if (counter % 2 == 0) {
    digitalWrite(13, HIGH);
  } else {
    digitalWrite(13, LOW);
  }
  counter += 1;
  delay(1000);
}
```

## Windows-specific notes
- `#line` paths: forward slashes (see above).
- Lexer must accept CRLF line endings (`\r?\n`) and mixed tabs/spaces consistently.
- Spawning tools: use `child_process.spawn` with an args array (no shell string); `arduino-cli.exe`
  may need its full path in settings. `npx`/npm scripts are `.cmd` files on Windows (need `shell: true` if spawned).
- Ports are `COM3`, `COM4`, … — always take them from `board list` instead of hard-coding.
- Clone boards (CH340/CP210x) may need a USB driver before a port appears.
- An open serial monitor (Arduino IDE or extension) locks the COM port and makes upload fail — close it before uploading.
- Install arduino-cli via `winget install ArduinoSA.CLI` (or the zip from arduino.cc), then
  `arduino-cli core install arduino:avr`.
- Using `antlr-ng` avoids needing Java on the build machine.

## Environment (validated 2026-11-15, Windows 11, PowerShell 5.1)
| Tool | Version | Location / note |
|---|---|---|
| Node.js | 24.22.1 (upgraded from 20.9.0) | `C:\dev\nodejs` (MSI). vitest 5 needs Node ≥22.12, @vscode/vsce 4 needs ≥22 |
| npm | 11.19.1 | blocks install scripts by default → allow `esbuild` (`allowScripts` in root package.json, or `npm install-scripts approve esbuild`) |
| git | 2.56 | `C:\dev\git` |
| VS Code | 1.143 | extensions: `mike-lischke.vscode-antlr4`, `ms-python.vscode-pylance` |
| arduino-cli | 1.6.0 | `C:\Program Files\Arduino CLI\arduino-cli.exe` (winget `ArduinoSA.CLI`); config `%LOCALAPPDATA%\Arduino15\arduino-cli.yaml` |
| arduino:avr core | 1.8.8 | reference `lcd_counter` .ino compiles for `arduino:avr:uno` (2098 B flash) |
| Libraries | LiquidCrystal 1.0.7, Servo 1.3.0 | for examples / integration tests |
| antlr-ng / antlr4ng | 1.0.10 / 3.0.16 | generate + parse verified, CRLF input OK |
| Java 17 | present | **not used** (pure TS) |
| Python | not installed (Store stub only) | not needed; Pylance works without an interpreter for `.pyi` stubs |

Notes:
- `winget`: the msstore source fails with a certificate error on this machine → always pass `--source winget`.
- Current npm majors: typescript **7.x** (native Go compiler — `tsc` CLI fine, but the JS compiler API changed;
  pin `typescript@5` if a tool needs the old API), vitest 5, esbuild 0.28, @vscode/vsce 4.
- After installing tools, open a fresh terminal / restart VS Code so PATH picks up arduino-cli.

### Hardware & Arduino IDE (validated 2026-11-15)
- Board: genuine **Arduino UNO** on **COM3** (VID 0x2341 / PID 0x0043), `arduino:avr:uno` — no extra driver.
  `board list` also shows **COM1** (built-in serial, no `matching_boards`) → the port picker should list ports
  with `matching_boards` first, or only USB ports.
- CLI upload verified: `arduino-cli compile --fqbn arduino:avr:uno --build-path <tmp> <sketch>` then
  `arduino-cli upload -p COM3 --fqbn arduino:avr:uno --input-dir <tmp>` (Lesson 5 sketch, exit 0).
  Using `--build-path` keeps build output out of the sketch folder.
- Arduino IDE 2 is installed at `C:\Program Files\Arduino IDE`; it bundles the **same arduino-cli 1.6.0** and shares
  `%LOCALAPPDATA%\Arduino15` (cores + built-in libs: LiquidCrystal, Servo, Stepper, SD, …).
- **Sketchbook mismatch:** the IDE's sketchbook (`directories.user`, in `%USERPROFILE%\.arduinoIDE\arduino-cli.yaml`) is
  `C:\balage\git\py2ard\examples-c`, while the standalone CLI uses `%USERPROFILE%\Documents\Arduino`.
  Libraries installed in one are invisible to the other → align both (or have the extension pass `--config-file`).
- Test corpus: `examples-c/` holds the Elegoo kit lessons 4–33 (`.ino` + library zips); `libs/` holds the library zips
  (DHT, DS3231, HC-SR04, IRremote, Keypad, LedControl, MPU6050, QMI8658C, rfid, pitches, …).
  Ported lessons go to `examples-py/` with the identical folder tree (see "examples-py layout" above).
  Zips install with `arduino-cli lib install --zip-path <zip>` (requires `library.enable_unsafe_install: true`
  in the CLI config).

## Status
- 2026-11-15 — **Scaffold done:** npm workspaces; `packages/transpiler` (split lexer/parser grammar in `grammar/`,
  `PySubsetLexerBase` for INDENT/DEDENT, `parse()` → tree + diagnostics, `sketchPathFor()`, CLI that only parses so far);
  `packages/vscode-ext` (command `pyArd.transpile` + syntax diagnostics on save, settings from this plan, esbuild bundle,
  `.vsix` packaging works). 36 vitest tests (layout, CRLF, tabs, subset accept/reject, all `examples-py` parse).
  Toolchain: TypeScript 7.0 builds cleanly, antlr-ng generates without warnings.
- Next: AST builder + semantic checks + C++ emitter (first target: Lesson 5 Digital Inputs), golden tests,
  friendlier syntax messages (ANTLR's `mismatched input '\n' expecting {'->', ':'}`; one missing `:` currently yields 3 errors).
- 2026-11-15 — **Emitter, first vertical slice done.** Pipeline: `parse()` → `buildModule()` (own AST, `src/ast.ts`) →
  `emitModule()` (analysis + C++ in one class, `src/emit.ts`) → `transpile()`. CLI writes `X/X.ino`; the extension's
  command writes it too (and `pyArd.transpileOnSave`). Lesson 5 transpiles, compiles (938 B vs 948 B for the original C++)
  and was **uploaded to the UNO**; `Extra/lcd_counter` and `Extra/features` (most of the subset) compile with
  `--warnings all` and no warnings in generated code. 76 unit/golden tests + 3 arduino-cli compile tests.

### Emitter decisions (as implemented)
- Output order: header comment, `#include <Arduino.h>`, library includes, **prototypes for all functions**, then
  globals (source order), then functions (source order). Comments in the .py are not carried over (yet).
- `#line` paths are **relative to the sketch folder** (`"X.ard.py"`, or `"../foo.ard.py"` for a loose file) — machine-independent
  golden files; the extension resolves them against the sketch folder. A `#line` is only emitted where the C++ line
  count drifts from the Python line.
- Globals: never reassigned + literal initialiser → `const` (incl. arrays `const int pins[] = {…}` and `const String`).
  Reassigned = assigned in a function under `global`, or element-assigned (`buf[i] = …`).
- Locals: declared at the first assignment if that is at function-body level; otherwise **hoisted** to the top of
  the function with the type of the first assignment (dry-run inference); for-loop-only variables live in the `for` header.
- Integer literals get `L` / `UL` when they don't fit a 16-bit `int`; `2 ** 10` is constant-folded, other `**` → `pow()` (float).
- `/` is always float division (`(float)a / b`), `//` on ints → C `/` (truncates toward zero: differs from Python for
  negative operands), `%` on floats → `fmod`, `//` on floats → `floor`.
- Strings are Arduino `String`; `"a" + x` becomes `String("a") + x` (never pointer arithmetic); f-strings → concatenation
  (format specs not supported yet); `if s:` → `s.length() > 0`.
- `print(…, sep=, end=)` → `Serial.print`/`println`, literal strings wrapped in `F()` (kept in flash). `Serial.begin()` is up to the user.
- Return types without annotation are inferred; C++11 (avr-gcc `-std=gnu++11`) can't deduce `auto` return types, so an
  uninferable one is an error asking for `-> T`.
- Unknown names/calls/methods pass through verbatim (types: a small table for `millis`, `analogRead`, …; else `auto`).
- Environment: the standalone arduino-cli now uses the IDE's built-in libraries
  (`directories.builtin.libraries = %LOCALAPPDATA%\Arduino15\libraries`; Servo lives there, the IDE removed the user copy).

### Next
- Friendlier syntax error messages; carry `#` comments into the C++; map arduino-cli compile errors back to the .ard.py
  (extension compile/upload commands, board/port picker); `arduino.pyi` stubs; port more lessons to `examples-py`.
- 2026-11-15 — Source extension changed to **`.ard.py`**; extension, CLI, tests and examples updated (78 tests + 3 compile tests pass).
- 2026-11-15 — **Extension: arduino-cli integration done** (plan features 1–4). Commands Compile / Upload / Serial Monitor /
  Select Board / Select Port / Add Arduino API Stubs; editor-title buttons and status-bar board+port items for `*.ard.py`.
  Compiler output is parsed (`src/arduino.ts`, unit-tested) and mapped back to the `.ard.py` line via the relative `#line`
  paths (gcc's column refers to C++, so the whole Python line is marked). Missing headers → "Install <Lib>"
  (`arduino-cli lib install`). Upload closes/reopens the extension's own serial monitor (port lock). arduino-cli is found
  on PATH or at `C:\Program Files\Arduino CLI` even when VS Code's PATH is stale. Build output goes to the extension's
  global storage (`--build-path`), not the sketch folder. Pylance stubs: `stubs/__builtins__.pyi` copied to the workspace
  root on request; optional `reportMissingImports: none` for C++-only library imports. Dev loop: F5 runs an esbuild
  watch that bundles the transpiler from source. Verified end to end against the real arduino-cli: a gcc error lands on
  the right `.ard.py` line; compile → upload of Lesson 5 to the UNO on COM3 succeeded.
- Next: friendlier syntax messages; carry `#` comments into the C++; f-string format specs; port more Elegoo lessons
  (each one shakes out missing subset features); library stubs for Pylance (LiquidCrystal, Servo…); test in Arduino IDE 2.x.
- 2026-11-15 — **Lesson batch 1 ported** (all 14 lessons without external libraries: 4, 6, 8, 13, 17, 18, 20, 24–30;
  15 of 30 incl. Lesson 5). All compile with `--warnings all`; flash sizes within a few % of the C++ originals
  (larger where an f-string replaces sprintf, smaller where repetition became a loop/function).
  Gaps found and closed while porting: `ord("0")` → `'0'` / `chr()`; `bitSet/bitClear/bitWrite` count as mutation;
  Arduino constants (`A0`, `HIGH`, …) are `const` initialisers; `Serial.read()` & co. have known return types;
  `for x in [1, 2, 3]` via a temporary const array; locals used only inside one block are declared there (`auto` allowed)
  instead of being hoisted.
- **Readable syntax errors**: only the first error is reported (like Python) and rewritten (`src/parser/syntaxMessages.ts`):
  missing `:`, expected/unexpected indentation, unclosed `(`, `else` without `if`, unterminated string, and
  "not supported by py-ard; use …" for class, try, lambda, dict, tuple, comprehension, slicing, `is`.
- **Auto `Serial.begin()`**: a sketch that uses `print()` but never calls `Serial.begin` gets
  `Serial.begin(<pyArd.monitorBaudRate>)` at the top of `setup()` (CLI/library default 9600, option `serialBaud`).
- **Errors while typing**: the extension checks `.ard.py` files 300 ms after the last keystroke and on open.
- Next: lessons that need libraries (9 Servo, 10 SR04, 11 Keypad, 12 DHT, 14 IR, 15 LedControl, 16 MPU6050/QMI8658,
  19 DS1307, 21 RFID, 22/23 LCD, 31–33 Stepper) — needs library installation from `libs/*.zip` and probably
  Pylance stubs per library; carry `#` comments into the C++; f-string format specs.
- 2026-11-15 — **Library installation in the extension.** Commands Install Library… (Library Manager search as you
  type), Install Library from ZIP…, Install Libraries from Folder… (kit `libs/`: new ones preselected, installed and
  built-in ones skipped), and "Find Library for Foo.h" after a missing-header compile error (workspace ZIPs containing
  the header first, then Library Manager entries whose `provides_includes` lists it, then name matches — many index
  entries list no headers, e.g. Adafruit "DHT sensor library"). ZIPs go through `arduino-cli lib install --zip-path`
  with `ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL=true` set only for that call (no global config change); ZIPs without a
  top-level folder (kit `DHT.zip` = dht_nonblocking) are extracted with fflate into `<sketchbook>/libraries/<name>`.
  Kit header names differ from library names (HC-SR04.zip → SR04.h, rfid.zip → MFRC522.h), hence the header lookup.
  Installed on this machine so far: kit HC-SR04 and DHT (in `Documents\Arduino\libraries`).
- 2026-11-15 — **All Elegoo lessons ported** (31 sketches for lessons 4–33; lesson 16 has two). The library lessons
  (7, 9–12, 14–16, 19, 21–23, 31–33) use the kit libraries, now installed from `libs/*.zip`. All 33 examples-py sketches
  compile with `--warnings all` and no warnings in generated code; pyright reports nothing but the (silenced) C++-only imports.
  Flash vs. the C++ originals: equal or within ~1–2 % for most; smaller where repetition became a loop (lesson 15: 2228
  vs 2570) or an f-string replaced sprintf (lesson 18: 1912 vs 3074); QMI-8658 is larger (`list[str]` → `String[]`).
  New transpiler features for these lessons:
  - `byref(x)` → `&x` for C++ out-parameters (DHT `measure`, IRremote `decode`, MFRC522 dump); counts as a mutation.
  - type-name casts: `byte(0)`, `ulong(x)`, `uint8_t(x)`, … → `(byte)0`, …
  - f-string format specs `.Nf`, `f`, `d`, `x`, `b`, `o` (→ `String(x, N)` / `String(x, HEX)`); inside `print()` an
    f-string is printed piece by piece (`Serial.print(t, 1)`), so no String object is built — saves ~1.5 KB flash.
  - nested library types / static members: `MFRC522.MIFARE_Key()` → `MFRC522::MIFARE_Key key;` (capitalised attribute
    of an imported name).
  - `list[char]` initialised with one-character strings → `char a[] = {'1', 'A', …}` (Keypad keymap).
  - arrays are never `const` any more: library functions take plain pointers (`Keypad(…, byte* rowPins, …)`).
  - stubs: `byref`, `log`/`exp`/trig functions, `__DATE__`/`__TIME__`.
- Not verified on hardware yet except Lesson 5 (all others: compiled only).
- 2026-11-15 — **Pylance stubs for libraries, generated from C++ headers** (`packages/vscode-ext/src/headerStubs.ts`):
  a heuristic header reader (classes/structs with public methods, overloaded constructors, defaults, unnamed
  parameters, fields, nested enums and `typedef struct`, top-level functions/enums/constants, `#define` constants and
  function-like macros, `extern Type obj;`) writes `typings/<Header>.pyi` for every installed library incl. platform
  libraries (Wire, SPI). C++ → Python types: integers → int, float/double → float, char*/String → str, pointers → Any
  (works with `byref`), known classes by name (`MFRC522::Uid` → `MFRC522.Uid`). `import Wire` + `Wire.begin()`: the
  global object's methods are also module functions. Core API moved to `typings/Arduino.pyi` (stubs import
  Print/Stream from it); `__builtins__.pyi` is just `from Arduino import *`. Workspace setting now hides only
  `reportMissingModuleSource` (a misspelt or uninstalled library import is reported again).
  Verified with pyright: 0 errors over all 33 examples; `lcd.setCursor`, inherited `lcd.print`, `reader.uid.uidByte`,
  `Wire.read()` resolve, `lcd.setCursr` is an error. Generated stubs for the kit + built-in libraries are committed
  in the repo root and examples-py.
- 2026-11-15 — **Comments carried into the C++.** The lexer puts `#` comments on the hidden channel; `PySubsetLexerBase`
  collects them (line, column, text, trailing or not) plus the lines that hold code, and drops them from the parser's
  stream. The emitter writes them as `//` comments: a trailing comment goes onto the C++ line of its statement
  (`if (...) {  // why`), full-line comments before the statement that follows them, at its indentation; comments
  after a block's last statement stay in the block while they are indented at least as far as its statements.
  Module-level comments stay with the global or function that follows them in the source, even though globals are
  emitted before functions; a file's leading comments land above the first global. Blank lines now follow the source's
  real blank lines (lines that emit nothing, like `global` or `else:`, no longer cause one), and comment lines carry
  their Python line, so fewer `#line` directives are needed. A trailing `\` in a comment is defused (it would continue
  a C++ `//` comment). Option `comments: false` (API) turns it off. All 33 examples still compile without warnings.
