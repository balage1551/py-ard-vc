# Setting up py-ard on a new Windows PC

Instructions for Claude Code (or a person) on the target PC. The goal: the user can open VS Code, write an
Arduino sketch in Python (`*.ard.py`), and compile/upload it to an Arduino UNO with buttons, like with any other
extension. Nothing is published: py-ard is installed from the `.vsix` file in this package, and no development
tools (Node, git, the py-ard source) are needed.

The user asked for this setup, so installing the software below is expected. Still tell the user what you are
about to install before each `winget` call, and stop to ask if something looks different from what is described here.

## Package contents

This folder (unzipped from `py-ard-<version>-install.zip`):

```
INSTALL.md                    this file
py-ard-vscode-<version>.vsix  the VS Code extension
libs/*.zip                    Arduino libraries from the Elegoo kit (Servo, LiquidCrystal, DHT, rfid, …)
examples-py/                  the kit lessons as Python sketches (Lesson 4 … 33, Extra)
```

Recommended: copy `examples-py` to a place the user owns, e.g. `%USERPROFILE%\Documents\py-ard\examples-py`, and
keep the rest (the `.vsix` and `libs`) next to it for later reinstalls.

## 1. Programs (winget)

Check first what is already there (`code --version`, `winget list`). Install only what is missing.

```powershell
winget install --id Microsoft.VisualStudioCode -e --source winget
winget install --id ArduinoSA.CLI -e --source winget
```

- Always pass `--source winget`: the default also queries the msstore source, which can fail with a certificate error.
- After installing, the current shell's PATH is stale. Use the full paths until the shell is restarted:
  - `"$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd"` (user install) or
    `"C:\Program Files\Microsoft VS Code\bin\code.cmd"` (system install);
  - `"C:\Program Files\Arduino CLI\arduino-cli.exe"`.

## 2. Arduino AVR core

```powershell
arduino-cli config init          # only if it says no config exists; harmless "already exists" otherwise
arduino-cli core update-index
arduino-cli core install arduino:avr
arduino-cli core list            # expect arduino:avr
```

The Arduino IDE is **not** needed. (If it is installed anyway, it shares the same libraries folder.)

## 3. VS Code extensions

```powershell
code --install-extension ms-python.python          # brings Pylance: completion in .ard.py files
code --install-extension <this folder>\py-ard-vscode-<version>.vsix
code --list-extensions                             # expect py-ard.py-ard-vscode and ms-python.python
```

A newer py-ard version later: run the same `--install-extension` with the new `.vsix`; it replaces the old one.

## 4. Kit libraries

Install all ZIPs from `libs\`. Easiest from VS Code (step 5 opens it): command palette (Ctrl+Shift+P) →
**py-ard: Install Libraries from Folder…** → pick the `libs` folder → keep all preselected → OK.

From the command line instead (the same result):

```powershell
$env:ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL = "true"   # needed for --zip-path; only for this shell
Get-ChildItem <this folder>\libs\*.zip | Where-Object Name -ne "DHT.zip" | ForEach-Object {
  arduino-cli lib install --zip-path $_.FullName
}
Remove-Item Env:ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL
# DHT.zip has no top-level folder; arduino-cli can't install it. Unzip it into its own folder:
Expand-Archive <this folder>\libs\DHT.zip "$env:USERPROFILE\Documents\Arduino\libraries\DHT"
arduino-cli lib list    # expect 13 libraries: DHT_nonblocking, DS3231, HC-SR04, IRremote, Keypad, LedControl,
                        # LiquidCrystal, MFRC522, MPU6050, pitches, QMI8658C, Servo, Stepper
```

(The libraries folder is `Documents\Arduino\libraries`; if Documents is redirected, e.g. to OneDrive,
`arduino-cli config dump` shows the real `directories.user`.)

## 5. Open the examples and connect the board

1. Plug in the Arduino UNO with USB. `arduino-cli board list` should show a COM port, ideally with
   "Arduino UNO / arduino:avr:uno". If no new port appears at all, the board needs a USB driver (clone boards
   often use a CH340 chip): ask the user to install it from Windows Update or the board maker; don't download
   drivers from elsewhere.
2. Open the folder: `code <path>\examples-py`.
3. `examples-py\.vscode\settings.json` contains `"pyArd.port": "COM3"` from the original PC. If the board is on a
   different port, click the port in VS Code's status bar (bottom) and pick it; that updates the setting.
   The board item next to it should say `arduino:avr:uno`.
4. Command palette → **py-ard: Add / Update Pylance Stubs (Arduino API + Libraries)**, after step 4 (libraries).
   `examples-py` already contains stubs from the original PC, so VS Code won't offer this by itself; running it
   regenerates `typings\` from the libraries installed on this PC. (In a new, empty folder VS Code offers
   "Add Stubs" when the first `.ard.py` is opened: accept it.)

## 6. Check that it works

1. Open `Lesson 5 Digital Inputs\Digital_Inputs\Digital_Inputs.ard.py`.
2. Click **✓** (Compile) in the editor title bar. Expect "py-ard: compiled — … bytes" in the status bar
   (details in the "py-ard" output panel); `Digital_Inputs.ino` appears next to the `.ard.py`.
3. Click **→** (Upload). Expect "py-ard: uploaded to COMx" in the status bar.
4. Click the **plug** icon (Serial Monitor). Expect `Set up complete.` in the terminal (9600 baud).
5. Open `Lesson 22 LCD Display\HelloWorld\HelloWorld.ard.py`, type `lcd.` and expect a completion list (setCursor, print, …).
   If it shows nothing: command palette → **Python: Restart Language Server**.
6. Compile one library lesson too (e.g. `Lesson 9 Servo\servo\servo.ard.py`) to confirm the libraries are found.

Command-line check without VS Code, if needed:

```powershell
arduino-cli compile --fqbn arduino:avr:uno "<path>\examples-py\Lesson 5 Digital Inputs\Digital_Inputs"
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| "arduino-cli not found" in VS Code | Restart VS Code (stale PATH), or set `pyArd.arduinoCliPath` to `C:\Program Files\Arduino CLI\arduino-cli.exe`. |
| `Foo.h: No such file or directory` | The library is missing: repeat step 4, or use the "Install …" / "Find Library for Foo.h" button VS Code shows. |
| Upload: port busy / access denied | Close any serial monitor (also the Arduino IDE's) and retry. |
| Upload: `programmer is not responding` | Wrong board or port: check `arduino-cli board list`, pick the port again in the status bar. |
| Pylance underlines Arduino names (`pinMode`, `HIGH`) | Run **py-ard: Add / Update Pylance Stubs** in the opened folder, then Python: Restart Language Server. |

## For the user: daily use

- New sketch: create a folder `MySketch` with a file `MySketch.ard.py` inside, containing `def setup():` and
  `def loop():`. ✓ compiles, → uploads, the plug opens the serial monitor.
- `print(...)` writes to the serial monitor.
- Errors are underlined while typing; hover for the message.
- The `.ino` file next to the sketch is generated: edit the `.ard.py`, not the `.ino`.
