# Python port of examples-c/Lesson 11 Membrane Switch Module/custom_keypad/custom_keypad.ino
# Prints the keys pressed on a 4x4 membrane keypad. Needs the kit library Keypad (libs/Keypad.zip).
from Keypad import Keypad, makeKeymap

ROWS: byte = 4  # four rows
COLS: byte = 4  # four columns

# the symbols on the keypad buttons, row by row
hexaKeys: list[char] = [
    "1", "2", "3", "A",
    "4", "5", "6", "B",
    "7", "8", "9", "C",
    "*", "0", "#", "D",
]
rowPins: list[byte] = [9, 8, 7, 6]  # row pinouts of the keypad
colPins: list[byte] = [5, 4, 3, 2]  # column pinouts of the keypad

customKeypad = Keypad(makeKeymap(hexaKeys), rowPins, colPins, ROWS, COLS)


def setup():
    Serial.begin(9600)


def loop():
    customKey = customKeypad.getKey()
    if customKey:
        print(customKey)
