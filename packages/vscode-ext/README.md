# py-ard: Python for Arduino

Write Arduino sketches in a small Python subset (`*.ard.py`), and compile and upload them from VS Code.
py-ard transpiles each sketch to a normal Arduino `.ino` next to it and drives arduino-cli.

```python
LED = 13

def setup():
    pinMode(LED, OUTPUT)

def loop():
    digitalWrite(LED, HIGH)
    delay(500)
    digitalWrite(LED, LOW)
    delay(500)
```

## Getting started

1. Install [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/):
   - Windows: `winget install --id ArduinoSA.CLI -e --source winget`
   - macOS: `brew install arduino-cli`
   - Linux: see the installation page; add yourself to the `dialout` group (or your distribution's equivalent)
     so uploads can open the serial port.
2. Install the core for your board, e.g. for the UNO: `arduino-cli core update-index` and
   `arduino-cli core install arduino:avr`.
3. Optional, recommended: the [Python extension](https://marketplace.visualstudio.com/items?itemName=ms-python.python)
   (Pylance) for completion and type checks in `.ard.py` files.
4. Create a folder `Blink` with a file `Blink.ard.py` (the code above), open it, and click **✓ Compile**.
   Accept "Add Stubs" when py-ard offers it.
5. Plug in the board, pick the port in the status bar, and click **→ Upload**.

If VS Code says arduino-cli is not found, restart VS Code (it may have been started before arduino-cli was
installed), or set `pyArd.arduinoCliPath`.

## Use

In a `*.ard.py` file:

- **✓ Compile**, **→ Upload** and **Serial Monitor** buttons in the editor title (also "py-ard:" in the command palette).
  Upload compiles first.
- Board and port in the status bar; click to change.
- Errors are shown while you type; compiler errors appear on the Python line they come from.
- `print()` works without `Serial.begin()`; py-ard adds it (`pyArd.monitorBaudRate`, default 9600).
- `#` comments are kept in the generated `.ino`.
- Libraries: **py-ard: Install Library…**, **Install Library from ZIP…**, **Install Libraries from Folder…**.
  A missing header after Compile offers to find and install the library.
- **py-ard: Add / Update Pylance Stubs** gives completion for the Arduino API and every installed library
  (`typings/*.pyi`, `__builtins__.pyi`); library stubs refresh after each install.

## Settings

Path settings accept `~`, `${userHome}`, `${workspaceFolder}` and `${env:NAME}`; relative paths are relative to
the workspace folder. In a multi-root workspace the settings can differ per folder.

| Setting | Default | |
|---|---|---|
| `pyArd.fqbn` | `arduino:avr:uno` | Board (status bar / **Select Board**). |
| `pyArd.port` | | Upload and monitor port; empty = ask. |
| `pyArd.monitorBaudRate` | `9600` | Serial monitor speed, also used for the automatic `Serial.begin()`. |
| `pyArd.monitorExtraArgs` | `[]` | Extra `arduino-cli monitor` arguments, e.g. `["-c", "dtr=off"]`. |
| `pyArd.arduinoCliPath` | `arduino-cli` | Command name (searched on PATH and the usual install folders) or path. |
| `pyArd.arduinoCliConfigFile` | | `--config-file` for every arduino-cli call: portable setups, another sketchbook, extra board URLs. |
| `pyArd.compileWarnings` | `default` | `none`, `default`, `more`, `all`. |
| `pyArd.compileExtraArgs` | `[]` | e.g. `["--verbose"]`, `["--build-property", "build.extra_flags=-DDEBUG"]`. |
| `pyArd.uploadExtraArgs` | `[]` | e.g. `["--verify"]`, `["--programmer", "usbasp"]`. |
| `pyArd.libraryPaths` | `[]` | Extra library folders (`--libraries`), also used for the stubs. |
| `pyArd.buildPath` | | Build output folder; empty = the extension's storage. |
| `pyArd.checkWhileTyping` | `true` | Otherwise errors are checked on open and save. |
| `pyArd.transpileOnSave` | `false` | Write the `.ino` on every save. |
| `pyArd.autoSerialBegin` | `true` | Add `Serial.begin()` when `print()` is used without it. |
| `pyArd.keepComments` | `true` | `#` comments → `//` comments in the `.ino`. |
| `pyArd.lineDirectives` | `true` | `#line` directives, so compiler errors point at the Python line. |
| `pyArd.headerOverrides` | `{}` | Module → header, for libraries whose header has another name. |
| `pyArd.offerStubs` | `true` | Offer the Pylance stubs when a `.ard.py` is opened in a folder without them. |
| `pyArd.stubsPath` | `typings` | Folder of the generated `.pyi` files (`__builtins__.pyi` stays in the folder root). |
| `pyArd.configurePylance` | `true` | Let **Add Stubs** set `python.analysis.stubPath` and silence `reportMissingModuleSource`. |

In Restricted Mode (untrusted folders) the settings that name programs, files or folders
(`arduinoCliPath`, `arduinoCliConfigFile`, `*ExtraArgs`, `libraryPaths`, `buildPath`) are only read from the user
settings, so a downloaded project cannot make py-ard run a different program.

## Limits

A Python subset: no classes, exceptions, dicts, tuples, lambdas or slicing (reported as errors). Libraries are
used through their C++ API, e.g. `lcd = LiquidCrystal(7, 8, 9, 10, 11, 12)`, `dht.measure(byref(t), byref(h))`.

## Privacy

py-ard collects no telemetry and sends nothing anywhere. It runs arduino-cli on your machine; arduino-cli itself
downloads board cores and libraries when you ask it to install them.

## Feedback

Bugs and ideas: [GitHub issues](https://github.com/balage1551/py-ard-vc/issues).

---

py-ard is an independent project, not affiliated with or endorsed by Arduino SA. "Arduino" is a trademark of
Arduino SA. Licensed under the [MIT License](LICENSE).
