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

## Requirements

- [arduino-cli](https://arduino.github.io/arduino-cli/) with the core for your board
  (Windows: `winget install --id ArduinoSA.CLI -e --source winget`, then `arduino-cli core install arduino:avr`).
- The Python extension (Pylance) for completion in `.ard.py` files (optional).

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

`pyArd.arduinoCliPath`, `pyArd.fqbn`, `pyArd.port`, `pyArd.monitorBaudRate`, `pyArd.compileWarnings`,
`pyArd.headerOverrides`, `pyArd.transpileOnSave`.

## Limits

A Python subset: no classes, exceptions, dicts, tuples, lambdas or slicing (reported as errors). Libraries are
used through their C++ API, e.g. `lcd = LiquidCrystal(7, 8, 9, 10, 11, 12)`, `dht.measure(byref(t), byref(h))`.
