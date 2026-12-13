# py-ard

Write Arduino sketches in a small Python subset (`*.ard.py` files), transpile them to `.ino`, compile/upload with arduino-cli — from VS Code.
Design and decisions: [py-ard-PLAN.md](py-ard-PLAN.md).

## Layout

```
packages/transpiler/   pure TS: ANTLR grammar (grammar/*.g4), lexer base, parser API, CLI — no vscode imports
packages/vscode-ext/   VS Code extension (bundled with esbuild)
examples-c/            original Elegoo kit lessons (C++ reference)
examples-py/           Python ports (X/X.ard.py → X/X.ino), same folder tree as examples-c
libs/                  library zips from the kit
```

## Prerequisites (Windows)

- Node.js ≥ 24 (`.node-version`)
- arduino-cli (`winget install --id ArduinoSA.CLI -e --source winget`, then `arduino-cli core install arduino:avr`)

## Commands

```
npm install          # once
npm run build        # antlr-ng generates the parser, then tsc (transpiler) + esbuild (extension)
npm run watch        # rebuild the extension bundle (incl. transpiler sources) on every change
npm test             # vitest: transpiler unit + golden tests, extension helper tests
npm run test:update -w @py-ard/transpiler   # regenerate examples-py/**/X.ino after an intended change
npm run test:compile -w @py-ard/transpiler  # compile every examples-py sketch with arduino-cli
npm run typecheck
npm run package      # builds packages/vscode-ext/py-ard-vscode-<version>.vsix
npm run package:install   # release/py-ard-<version>-install.zip: .vsix + libs + examples-py + install/INSTALL.md (setup on another PC)
node packages/transpiler/dist/cli.js <file.ard.py>   # writes X/X.ino (--stdout, --check, --no-line)
```

The generated parser (`packages/transpiler/src/generated/`) is not committed; `build`, `test` and `typecheck` regenerate it.

## Developing the extension

Open this folder in VS Code and press **F5** ("Run Extension"). It starts the `watch` task and opens `examples-py`
in an Extension Development Host. After editing code: wait for the watch build (a second), then in the host window
run **Developer: Reload Window**. Restart with **Ctrl+Shift+F5** instead when `packages/vscode-ext/package.json`
changed, or after editing the grammar (`npm run gen` regenerates the parser).

## Using the extension

In a `*.ard.py` file:

- Editor title buttons: **✓ Compile**, **→ Upload**, **plug: Serial Monitor** (also in the command palette under "py-ard:").
- Status bar: board (`arduino:avr:uno`) and port (`COM3`); click to change. Port selection lists what
  `arduino-cli board list` finds, recognised boards first; settings are stored in the workspace.
- Errors are checked while you type (syntax and py-ard rules); compiler errors after Compile.
- `#` comments are carried into the `.ino` as `//` comments (trailing ones stay on their line).
- `print()` works without `Serial.begin()`: py-ard adds it to `setup()` with `pyArd.monitorBaudRate` if the sketch has none.
- Compile transpiles, writes `X/X.ino`, runs `arduino-cli compile`; compiler errors appear on the `.ard.py` line
  they come from (via `#line`). A missing library (`Foo.h: No such file`) gets an "Install Foo" button.
- Libraries (command palette):
  - **py-ard: Install Library…** — searches the Arduino Library Manager as you type.
  - **py-ard: Install Library from ZIP…** / **Install Libraries from Folder…** — e.g. the kit's `libs/*.zip`; the folder
    command preselects new libraries and skips ones that are installed or built into the Arduino tools.
    ZIPs without a top-level folder (the kit's `DHT.zip`) are extracted into the sketchbook's `libraries/` folder.
  - After a failed compile with a missing header, **Find Library for Foo.h** offers workspace ZIPs containing that
    header first, then Library Manager libraries that list it (or whose name matches).
- Upload compiles first, closes a serial monitor opened by the extension (it would lock the port) and reopens it afterwards.
- Serial monitor: `arduino-cli monitor` in a terminal; baud rate from `pyArd.monitorBaudRate` (default 9600).
- **py-ard: Add / Update Pylance Stubs (Arduino API + Libraries)** gives Pylance completions and checks for the
  Arduino API and every installed library (offered when a `.ard.py` opens; library stubs are refreshed after each
  library install):
  - `typings/Arduino.pyi` — the core API (`pinMode`, `HIGH`, `Serial`, `Print`/`Stream`, `byte`, `volatile[...]`, `byref`, …),
    and `__builtins__.pyi` (`from Arduino import *`) so sketches need no import for it;
  - `typings/<Header>.pyi` — generated from each installed library's C++ header (classes, methods, constructors,
    constants, enums, nested types, global objects like `Wire`), so `lcd.` lists LiquidCrystal's methods;
  - sets `reportMissingModuleSource: none` (stubs have no Python source behind them — expected).
- Settings: `pyArd.arduinoCliPath` (default searches PATH and `C:\Program Files\Arduino CLI`), `pyArd.fqbn`, `pyArd.port`,
  `pyArd.monitorBaudRate`, `pyArd.compileWarnings`, `pyArd.headerOverrides`, `pyArd.transpileOnSave`.
