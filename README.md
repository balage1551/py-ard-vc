# py-ard: Python for Arduino

Write Arduino sketches in Python, and compile and upload them from VS Code.

py-ard understands a practical subset of Python. It turns each sketch (`Blink.ard.py`) into a normal Arduino
sketch (`Blink.ino`) and builds and uploads it with [arduino-cli](https://arduino.github.io/arduino-cli/), the official
Arduino command-line tool. Any Arduino library can be used directly, the same way as from C++.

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

**Contents:** [Features](#features) · [Requirements](#requirements) · [Quick start](#quick-start) ·
[Writing sketches](#writing-sketches) · [Examples](#examples) · [Libraries](#libraries) ·
[Compile, upload and serial monitor](#compile-upload-and-serial-monitor) · [Completion and type checks](#completion-and-type-checks-pylance) ·
[Settings](#settings) · [Troubleshooting](#troubleshooting) · [Limits](#limits)

## Features

- **Python syntax, Arduino semantics.** `setup()` and `loop()`, the whole Arduino API (`pinMode`, `analogRead`,
  `Serial`, `millis`, …) without imports, functions, globals, `if`/`while`/`for`, lists, strings and f-strings.
- **One click to the board.** ✓ Compile, → Upload and Serial Monitor buttons; board and port in the status bar.
- **Errors where you write them.** Mistakes are underlined while you type, and C++ compiler errors are shown on the
  Python line they come from.
- **Any Arduino library.** `from LiquidCrystal import LiquidCrystal` is all it takes. Install libraries from the Library
  Manager or from ZIP files inside VS Code; a missing library is detected after Compile and offered for installation.
- **Completion for the Arduino API and your libraries.** Python type stubs generated from the libraries' C++ headers
  let Pylance list `lcd.setCursor`, `servo.write` and friends, and flag misspelt names.
- **Readable output.** The generated `.ino` is plain Arduino C++ with your comments kept, so you can learn from it or
  continue in the Arduino IDE.

## Requirements

- **VS Code** 1.109 or newer.
- **arduino-cli** and the core (board support package) for your board. See [Quick start](#quick-start).
- **An Arduino board** and its USB cable. Tested on the Arduino UNO; other boards supported by arduino-cli work the
  same way. Clone boards with a CH340 or CP210x USB chip may need a USB driver before a port appears.
- Recommended: the [Python extension](https://marketplace.visualstudio.com/items?itemName=ms-python.python) (includes
  Pylance) for completion and type checks. A Python interpreter is **not** needed.

## Quick start

1. **Install arduino-cli.**
   - Windows: `winget install --id ArduinoSA.CLI -e --source winget`
   - macOS: `brew install arduino-cli`
   - Linux: follow the [installation guide](https://arduino.github.io/arduino-cli/latest/installation/), then add
     yourself to the `dialout` group (`sudo usermod -aG dialout $USER`, log out and in) so uploads can use the port.

   Restart VS Code afterwards, so it sees the new program.
2. **Install the core for your board** (once). For the UNO, Nano, Mega and other AVR boards:
   ```
   arduino-cli core update-index
   arduino-cli core install arduino:avr
   ```
3. **Create a sketch.** Make a folder `Blink`, and in it a file `Blink.ard.py` with the code at the top of this page.
   Open the folder in VS Code. When py-ard offers to add Pylance stubs, click **Add Stubs**.
4. **Connect the board.** Plug it in, click the port in the status bar (bottom left) and pick it. The board next to it
   should say `arduino:avr:uno`; click it to choose another board.
5. **Upload.** Click **→** (Upload) in the editor's title bar. The LED on the board starts blinking.

## Writing sketches

### Files and folders

A sketch is a file ending in **`.ard.py`**. Other `.py` files are ignored by py-ard, so it can live next to normal
Python projects. arduino-cli needs a sketch to be in a folder of the same name, so py-ard writes the generated C++ there:

| Source | Generated sketch |
|---|---|
| `Blink/Blink.ard.py` (recommended) | `Blink/Blink.ino`, next to the source |
| `projects/blink.ard.py` | `projects/blink/blink.ino` |

The `.ino` is regenerated on every Compile: edit the `.ard.py`, not the `.ino`.

### Program structure

Like an Arduino sketch, a py-ard sketch has `setup()` (runs once) and `loop()` (runs forever); both are required.
At module level (outside functions) only these are allowed: imports, variables and functions.

```python
from Servo import Servo        # libraries

servo = Servo()                # objects
ANGLE_STEP = 15                # constants
angle = 0                      # variables

def setup():
    servo.attach(9)

def loop():
    global angle               # needed to assign a module-level variable, as in Python
    angle = (angle + ANGLE_STEP) % 180
    servo.write(angle)
    delay(200)
```

### Variables and types

C++ needs a type for every variable; py-ard infers it from the first value:

| Python | C++ type |
|---|---|
| `count = 0` | `int` (16 bits on AVR boards: −32768 … 32767) |
| `big = 100000` | `long` (integer literals that don't fit an `int` get the next size) |
| `ratio = 0.5` | `float` |
| `ready = True` | `bool` |
| `name = "py-ard"` | `String` |
| `pins = [2, 3, 4]` | `int pins[3]` (a fixed-size array) |
| `start = millis()` | `unsigned long` (known Arduino functions have known types; others use `auto`) |

Give a type with an **annotation** when the value doesn't say it:

```python
last_time: ulong = 0           # unsigned long, for millis() values
level: byte = 0
readings: list[int] = [0, 0, 0, 0]
flags: list[bool] = [False, False]
counter: volatile[int] = 0     # shared with an interrupt handler
total: "unsigned int" = 0      # any C++ type name, as a string
```

Type names: `int`, `float`, `bool`, `str`, `byte`, `char`, `long`, `ulong` (unsigned long), `uint` (unsigned int),
`word`, `double`, the fixed-width C++ types (`uint8_t`, `int16_t`, `uint32_t`, …), `list[T]`, `volatile[T]`, and any
other C++ type written as a string. The same names work as conversions: `byte(x)`, `ulong(x)`.

- A module-level variable that is never changed becomes a C++ `const` (`LED = 13` → `const int LED = 13;`).
- A variable keeps its type: assigning a float to an `int` variable truncates, as in C++.
- A local variable first assigned inside an `if` or loop, but used after it, needs an annotation at its first
  assignment (py-ard tells you).

### Functions

```python
def average(a: int, b: int) -> float:
    return (a + b) / 2

def clamp(value: int, low: int = 0, high: int = 255):   # return type inferred: int
    if value < low:
        return low
    return min(value, high)
```

Parameters need type annotations; default values are allowed. The return type is inferred from the `return`
statements, or given with `-> T`; a function without a returned value is `void`. Functions can be called before their
definition. Nested functions, `*args` and keyword arguments (except for `print()`) are not supported.

### Control flow

`if` / `elif` / `else`, `while`, `for`, `break`, `continue`, `pass` and `return` work as in Python, as do conditional
expressions (`HIGH if on else LOW`) and chained comparisons (`0 < x <= 100`).

```python
for i in range(10):              # 0 … 9
    print(i)
for i in range(10, 0, -2):       # 10, 8, 6, 4, 2 (the step must be a number)
    print(i)
for pin in pins:                 # over an array
    pinMode(pin, OUTPUT)
for note in [262, 294, 330]:     # over a list literal
    tone(8, note, 200)
```

### Operators

Python's meaning is kept:

| Python | Meaning |
|---|---|
| `/` | always true division: `7 / 2` is `3.5` |
| `//` | integer division (on negative numbers it rounds toward zero, as in C++, not down as in Python) |
| `%` | remainder (also for floats) |
| `**` | power: `2 ** 10` is computed in advance, other powers use `pow()` |
| `and`, `or`, `not` | logical operators |
| `&`, `\|`, `^`, `~`, `<<`, `>>` | bit operators |
| `x += 1` etc. | augmented assignment (`/=` on an integer is an error; use `//=`) |

Watch the size of `int` on AVR boards: `30000 + 30000` overflows. Use `long` or `ulong` for large values and for
`millis()` arithmetic.

### Strings and printing

Strings are Arduino `String` objects: `+` joins them with numbers too, `len(s)` is their length, `if s:` tests for
non-empty, and Arduino's `String` methods work (`s.toUpperCase()`, `s.indexOf(",")`, `s.toInt()`, …).

f-strings are supported, with the format specs `.Nf` (decimals), `d`, `x` (hexadecimal), `b` (binary) and `o` (octal):

```python
print(f"T = {temperature:.1f} °C, raw = {value:x}")
```

`print()` writes to the serial monitor (`Serial`), with `sep=` and `end=`. If the sketch uses `print()` and never calls
`Serial.begin()`, py-ard adds `Serial.begin(9600)` to `setup()` (the speed is the `pyArd.monitorBaudRate` setting).
Text in `print()` is kept in flash memory, not RAM.

Conversions: `str(x)`, `int("42")`, `float("2.5")`, `int(x)`, `ord("A")`, `chr(65)`; also `abs`, `min`, `max`,
`round` and Arduino's `constrain` and `map`.

### The Arduino API

Everything from the Arduino reference is available without an import: `pinMode`, `digitalWrite`, `digitalRead`,
`analogRead`, `analogWrite`, `tone`, `millis`, `delay`, `Serial`, `attachInterrupt`, `HIGH`, `LOW`, `A0`, `LED_BUILTIN`,
`random`, `map`, `constrain`, `bitRead`, `shiftOut`, and so on. Names py-ard doesn't know are passed to the C++
compiler unchanged, so newer or board-specific functions work too.

### Comments

`#` comments are copied into the `.ino` as `//` comments. Docstrings are allowed (and ignored).

## Examples

The complete example sketches are in the [examples-py](https://github.com/balage1551/py-ard-vc/tree/main/examples-py)
folder of the GitHub repository; they are not installed with the extension. To try them, download the repository
(**Code → Download ZIP** on GitHub, or `git clone https://github.com/balage1551/py-ard-vc.git`) and open the
`examples-py` folder in VS Code. A few short ones first:

**Button and serial output:**

```python
BUTTON = 2
LED = LED_BUILTIN

presses = 0

def setup():
    pinMode(BUTTON, INPUT_PULLUP)
    pinMode(LED, OUTPUT)

def loop():
    global presses
    if digitalRead(BUTTON) == LOW:
        presses += 1
        digitalWrite(LED, HIGH)
        print(f"pressed {presses} times")
        delay(300)  # simple debounce
    else:
        digitalWrite(LED, LOW)
```

**Timing without `delay()`, and a function with a return value:**

```python
SENSOR = A0
last_report: ulong = 0

def to_volts(raw: int) -> float:
    return raw * 5.0 / 1023

def setup():
    Serial.begin(115200)

def loop():
    global last_report
    now = millis()
    if now - last_report >= 1000:
        last_report = now
        print("voltage:", to_volts(analogRead(SENSOR)))
```

**LCD display** (library LiquidCrystal):

```python
from LiquidCrystal import LiquidCrystal

lcd = LiquidCrystal(7, 8, 9, 10, 11, 12)  # RS, E, D4, D5, D6, D7

def setup():
    lcd.begin(16, 2)
    lcd.print("Hello, World!")

def loop():
    lcd.setCursor(0, 1)
    lcd.print(millis() // 1000)
```

**Interrupt handler:**

```python
pulses: volatile[ulong] = 0

def count():
    global pulses
    pulses += 1

def setup():
    pinMode(2, INPUT_PULLUP)
    attachInterrupt(digitalPinToInterrupt(2), count, FALLING)

def loop():
    print(pulses)
    delay(1000)
```

More in [examples-py](https://github.com/balage1551/py-ard-vc/tree/main/examples-py), each with the generated `.ino`
next to it:

- one sketch for each lesson of a common Arduino starter kit (LEDs, buttons, buzzers, servo, LCD, keypad, sensors,
  real-time clock, RFID, stepper motors, …);
- `Extra/morse`: plays a text as Morse code on an LED, with the text, speed and pin as variables at the top;
- `Extra/lcd_counter`: counts up on a 16×2 LCD, with the LED on pin 13 showing odd or even;
- `Extra/features`: uses most of the supported Python subset (a compile test, not meant to run on a board).

## Libraries

### Using a library

Import from a library as if it were a Python module: py-ard includes the C++ header of the same name.

```python
from LiquidCrystal import LiquidCrystal   # → #include <LiquidCrystal.h>
from Servo import Servo                   # → #include <Servo.h>
import Wire                               # → #include <Wire.h>; use as Wire.begin()
```

- **Objects:** calling a class creates an object: `lcd = LiquidCrystal(12, 11, 5, 4, 3, 2)` becomes
  `LiquidCrystal lcd(12, 11, 5, 4, 3, 2);`. Create library objects at module level.
- **Methods, constants and functions** of the library are used as they are: `lcd.print("hi")`, `NOTE_C5`.
- **Nested types:** `key = MFRC522.MIFARE_Key()` for C++ `MFRC522::MIFARE_Key key;`.
- **Output parameters:** where a C++ function fills in variables passed by pointer, wrap them in `byref()`:
  ```python
  temperature = 0.0
  humidity = 0.0

  def loop():
      if dht_sensor.measure(byref(temperature), byref(humidity)):
          print(f"{temperature:.1f} °C, {humidity:.0f} %")
  ```
- **Header named differently from the module:** map it in the `pyArd.headerOverrides` setting,
  e.g. `{"LiquidCrystal_I2C": "LiquidCrystal_I2C.h"}`. (Usually not needed: the module name is the header name.)

### Installing libraries

From the command palette (**Ctrl+Shift+P**, type "py-ard"):

- **py-ard: Install Library…** searches the Arduino Library Manager as you type and installs the chosen library.
- **py-ard: Install Library from ZIP…** installs a library ZIP file, such as the ones shipped with starter kits.
- **py-ard: Install Libraries from Folder…** installs every ZIP in a folder; new libraries are preselected,
  installed ones are skipped.
- After a compile error like `Servo.h: No such file or directory`, click **Find Library for Servo.h**: it lists ZIP files
  in your workspace that contain the header, then Library Manager libraries that provide it.

Libraries are installed into the Arduino sketchbook (`Documents/Arduino/libraries`), so they are shared with the
Arduino IDE. Project-local library folders can be added with `pyArd.libraryPaths`.

### Libraries that come with the core

The AVR core (`arduino:avr`) includes **Wire** (I²C), **SPI**, **EEPROM**, **SoftwareSerial** and **HID**: no
installation needed. The Arduino IDE also bundles **Servo**, **LiquidCrystal**, **Stepper**, **SD**, **Ethernet**,
**Keyboard**, **Mouse**, **Firmata** and **TFT**. With arduino-cli alone, install them by name with
**py-ard: Install Library…** (or `arduino-cli lib install Servo`).

### Tested libraries

These libraries are used by the example sketches, which all compile; they cover the usual patterns (objects, global
objects, out-parameters, nested types, keymaps, constants).

| Library | Import | Used for |
|---|---|---|
| Servo | `from Servo import Servo` | servo motors |
| LiquidCrystal | `from LiquidCrystal import LiquidCrystal` | 16×2 character LCDs |
| Stepper | `from Stepper import Stepper` | stepper motors (28BYJ-48 with ULN2003) |
| Wire | `import Wire` | I²C devices, e.g. the MPU-6050 accelerometer |
| SPI | `import SPI` | SPI devices, e.g. the RC522 RFID reader |
| Keypad | `from Keypad import Keypad, makeKeymap` | membrane keypads |
| IRremote | `from IRremote import IRrecv, decode_results` | infrared remote controls (2.x API) |
| LedControl | `from LedControl import LedControl` | MAX7219 LED matrices and 7-segment displays |
| MFRC522 | `from MFRC522 import MFRC522` | RC522 RFID reader |
| DS3231 | `from DS3231 import DS3231, RTCDateTime` | DS1307/DS3231 real-time clocks |
| dht_nonblocking | `from dht_nonblocking import DHT_nonblocking, DHT_TYPE_11` | DHT11/DHT22 temperature and humidity |
| SR04 | `from SR04 import SR04` | HC-SR04 ultrasonic distance sensor |
| QMI8658C | `from QMI8658C import QMI8658C` | QMI8658 accelerometer/gyroscope |
| pitches | `from pitches import NOTE_C5, NOTE_D5` | note frequencies for `tone()` |

Other libraries work the same way; py-ard has no per-library code. Libraries with the same name in the Library Manager
can be newer versions with a different API than the starter-kit ones used in the examples (IRremote 3.x and later,
for instance): follow the documentation of the version you install.

## Compile, upload and serial monitor

In a `.ard.py` file, the editor's title bar has three buttons (also in the command palette under "py-ard:"):

- **✓ Compile** saves the file, writes the `.ino` and compiles it. Compiler errors appear in the Problems panel and
  on the Python line they come from; the full output is in the **py-ard** output panel. The status bar shows the sketch
  size when it succeeds.
- **→ Upload** compiles, then uploads to the board. A serial monitor opened by py-ard is closed during the upload
  (it would block the port) and reopened afterwards.
- **Serial Monitor** (plug icon) opens `arduino-cli monitor` in a terminal at `pyArd.monitorBaudRate` (default 9600).
  Type into the terminal to send to the board.

The **status bar** shows the board and the port; click them to change. The board list shows the boards of installed
cores, and the connected boards arduino-cli recognises first. Your choice is saved in the workspace settings
(`pyArd.fqbn`, `pyArd.port`).

Other commands: **py-ard: Transpile to Arduino Sketch** (only writes the `.ino`), **Select Board**, **Select Port**.

## Completion and type checks (Pylance)

**py-ard: Add / Update Pylance Stubs** writes Python type stubs into the `typings` folder of the workspace folder:

- `Arduino.pyi`, the Arduino API, and `__builtins__.pyi`, which makes it available without imports;
- `<Header>.pyi` for every header of every installed library, generated from the C++ header, so `lcd.` lists
  LiquidCrystal's methods and a misspelt method is underlined.

py-ard offers this the first time you open a `.ard.py` in a folder, and refreshes the library stubs after each library
install. If completion doesn't update, run **Python: Restart Language Server**. Add the stub files to version control
or ignore them, as you prefer; they can always be regenerated.

To keep the stubs out of your projects, set `pyArd.stubsPath` in your **user** settings to a folder of its own,
for example `~/py-ard-stubs`. py-ard then writes the stubs there once, and points Pylance at that folder in your user
settings (`python.analysis.stubPath`), so every project uses it. The library stubs follow the board and libraries of
the project they were last generated from.

## Settings

Path settings accept `~`, `${userHome}`, `${workspaceFolder}` and `${env:NAME}`; relative paths are relative to the
workspace folder. In a multi-root workspace the settings can differ per folder.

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
| `pyArd.stubsPath` | `typings` | Folder of the stub files: relative to the workspace folder, or an absolute folder shared by all projects. |
| `pyArd.configurePylance` | `true` | Let **Add Stubs** set `python.analysis.stubPath` and silence `reportMissingModuleSource`. |

In Restricted Mode (folders you haven't marked as trusted), the settings that name programs, files or folders
(`arduinoCliPath`, `arduinoCliConfigFile`, `*ExtraArgs`, `libraryPaths`, `buildPath`) are only read from your user
settings, so a downloaded project cannot make py-ard run a different program.

## Troubleshooting

| Problem | What to do |
|---|---|
| "arduino-cli not found" | Restart VS Code (it may have started before arduino-cli was installed), or set `pyArd.arduinoCliPath`. |
| No boards in **Select Board** | Install the core: `arduino-cli core install arduino:avr`. |
| No port in **Select Port** | Check the cable (some are charge-only); clone boards may need a CH340/CP210x driver; on Linux, the `dialout` group. |
| Upload: port busy / access denied | Close other serial monitors (also the Arduino IDE's) and try again. |
| Upload: `programmer is not responding` | Wrong board or port: pick them again in the status bar. |
| `Foo.h: No such file or directory` | The library is missing: click **Find Library for Foo.h**. |
| Pylance underlines `pinMode`, `HIGH`, … | Run **py-ard: Add / Update Pylance Stubs**, then **Python: Restart Language Server**. |
| Pylance: "Import could not be resolved" for a library | Install the library (or check the spelling), then run **Add / Update Pylance Stubs**. |
| A wrong value after arithmetic | `int` is 16 bits on AVR boards: annotate the variable as `long` or `ulong`. |

The **py-ard** output panel (View → Output → py-ard) shows the exact arduino-cli commands and their output.

## Limits

py-ard is a subset of Python that maps directly onto C++ without a runtime, so these are not supported (and are
reported as errors): classes, exceptions (`try`/`raise`), `with`, dictionaries and sets, tuples and multiple assignment,
list comprehensions, lambdas, generators, slicing, negative indexes, `is`, nested functions, `*args` and keyword
arguments except for `print()`. Lists are fixed-size arrays (no `append`) and can't yet be passed to your own
functions. Libraries are used through their C++ API.

## Privacy

py-ard collects no telemetry and sends nothing anywhere. It runs arduino-cli on your machine; arduino-cli itself
downloads board cores and libraries when you ask it to install them.

## Feedback

Bugs and ideas: [GitHub issues](https://github.com/balage1551/py-ard-vc/issues).

---

py-ard is an independent project, not affiliated with or endorsed by Arduino SA. "Arduino" is a trademark of
Arduino SA. Licensed under the [MIT License](https://github.com/balage1551/py-ard-vc/blob/main/LICENSE).
