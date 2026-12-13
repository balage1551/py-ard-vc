# Developing py-ard

How to build, test and package py-ard. For using the extension, see [README.md](README.md); for releasing, [PUBLISHING.md](PUBLISHING.md).
Design and decisions: [py-ard-PLAN.md](py-ard-PLAN.md).

## Layout

```
packages/transpiler/   pure TS: ANTLR grammar (grammar/*.g4), lexer base, parser API, CLI — no vscode imports
packages/vscode-ext/   VS Code extension (bundled with esbuild)
examples-py/           Python ports of the Elegoo kit lessons (X/X.ard.py → X/X.ino); the golden-test corpus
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

See [README.md](README.md) (also the Marketplace page: `npm run package` copies it to `packages/vscode-ext/README.md`, which is git-ignored).
