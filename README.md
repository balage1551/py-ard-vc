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
npm test             # vitest: unit + golden tests (transpiler)
npm run test:update -w @py-ard/transpiler   # regenerate examples-py/**/X.ino after an intended change
npm run test:compile -w @py-ard/transpiler  # compile every examples-py sketch with arduino-cli
npm run typecheck
npm run package      # builds packages/vscode-ext/py-ard-vscode-<version>.vsix
node packages/transpiler/dist/cli.js <file.ard.py>   # writes X/X.ino (--stdout, --check, --no-line)
```

The generated parser (`packages/transpiler/src/generated/`) is not committed; `build`, `test` and `typecheck` regenerate it.

Debug the extension: open this folder in VS Code and press F5 ("Run Extension"); it opens `examples-py` in a
development host. Command palette → "py-ard: Transpile to Arduino Sketch".
