# Changelog

## 0.2.3 — 2026-12-13

- `pyArd.stubsPath` can be a folder outside the project, shared by all projects: set it in the user settings (for
  example `~/py-ard-stubs`), and nothing is written into the projects. All stub files, `__builtins__.pyi` included,
  now go into that folder (`typings` by default); the `__builtins__.pyi` that earlier versions put in the project root
  is removed when the stubs are updated. Pylance's `stubPath` is set at the same level as `pyArd.stubsPath`.
- README: where to get the example sketches (they are in the GitHub repository, not in the extension).

## 0.2.2 — 2026-12-13

- A list written over several lines keeps its rows in the `.ino`, with the comments on them; before, those
  comments ended up at the end of the file. Comments inside other multi-line statements now follow the statement.
- `len()` of a string is an `int`, so `for i in range(len(text))` no longer causes a signed/unsigned compiler warning.

## 0.2.1 — 2026-12-13

- Full user guide on the Marketplace page: quick start, the Python subset, examples, libraries (using,
  installing, tested ones), compile/upload, Pylance stubs, settings, troubleshooting.
- First release published by the GitHub release workflow.

## 0.2.0 — 2026-12-13

First Marketplace release. MIT licensed.

- New settings: `pyArd.arduinoCliConfigFile`, `pyArd.compileExtraArgs`, `pyArd.uploadExtraArgs`,
  `pyArd.monitorExtraArgs`, `pyArd.libraryPaths` (extra library folders for compiling and stubs), `pyArd.buildPath`,
  `pyArd.stubsPath`, `pyArd.offerStubs`, `pyArd.configurePylance`, `pyArd.checkWhileTyping`,
  `pyArd.autoSerialBegin`, `pyArd.keepComments`, `pyArd.lineDirectives`.
- `pyArd.arduinoCliPath` accepts a command name other than `arduino-cli`, a path without `.exe`, and `~`,
  `${userHome}`, `${workspaceFolder}`, `${env:NAME}`.
- Settings are read per workspace folder (multi-root workspaces).
- Restricted Mode: settings that name programs, files or folders are taken from the user settings only.

## 0.1.0 — 2026-11-15

First version.

**Transpiler (Python subset → Arduino C++)**

- `*.ard.py` sketches with `setup()` / `loop()`, functions, globals, `if`/`elif`/`else`, `while`, `for … in range()`
  and over lists, `break`/`continue`, `global`.
- Types inferred from literals and annotations (`int`, `float`, `bool`, `str`, `byte`, `ulong`, `uint`,
  `volatile[T]`, `list[T]`); constants become `const`.
- Python semantics kept: `/` is true division, `//` and `%` floor, `**` → `pow`, chained comparisons, string `+`,
  f-strings (with `.Nf`, `d`, `x`, `b`, `o` specs), `ord`/`chr`, type-name casts (`byte(x)`).
- `print()` → `Serial.print`/`println` with `F()` strings; `Serial.begin()` added automatically when missing.
- Arduino libraries used as they are: `from Servo import Servo` → `#include <Servo.h>`; `byref(x)` for C++
  out-parameters; nested library types (`MFRC522.MIFARE_Key`).
- `#` comments carried into the `.ino`; `#line` directives map compiler errors back to the Python line.
- Readable errors for syntax mistakes, unsupported Python (class, try, dict, …) and common slips such as a
  missing `global`.

**VS Code extension**

- Compile, Upload and Serial Monitor through arduino-cli; board and port pickers in the status bar.
- Errors shown while typing; compiler errors on the `.ard.py` line.
- Library installation: Library Manager search, ZIP files, a folder of ZIPs, and "Find Library for Foo.h"
  after a missing-header error.
- Pylance stubs for the Arduino API and for every installed library (generated from the C++ headers), so
  completion and type checks work in `.ard.py` files.

All 31 Elegoo kit lesson sketches are ported (`examples-py`) and compile; Lesson 5 is verified on an UNO.
