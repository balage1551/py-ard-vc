# Python port of examples-c/Lesson 15 MAX7219 LED Dot Matrix Module/MAX7219/MAX7219.ino
# Shows "Arduino" letter by letter on an 8x8 MAX7219 matrix, then row, column and single-LED patterns.
# Needs the kit library LedControl (libs/LedControl.zip).
from LedControl import LedControl

# pin 12 = DataIn, pin 10 = CLK, pin 11 = LOAD(CS); one MAX72XX
lc = LedControl(12, 10, 11, 1)

delaytime1: ulong = 500
delaytime2: ulong = 50

# five rows per letter: A r d u i n o
letters: list[byte] = [
    0b01111110, 0b10001000, 0b10001000, 0b10001000, 0b01111110,  # A
    0b00010000, 0b00100000, 0b00100000, 0b00010000, 0b00111110,  # r
    0b11111110, 0b00010010, 0b00100010, 0b00100010, 0b00011100,  # d
    0b00111110, 0b00000100, 0b00000010, 0b00000010, 0b00111100,  # u
    0b00000000, 0b00000010, 0b10111110, 0b00100010, 0b00000000,  # i
    0b00011110, 0b00100000, 0b00100000, 0b00010000, 0b00111110,  # n
    0b00011100, 0b00100010, 0b00100010, 0b00100010, 0b00011100,  # o
]


def setup():
    lc.shutdown(0, False)  # wake up the MAX72XX from power-saving mode
    lc.setIntensity(0, 8)  # medium brightness
    lc.clearDisplay(0)


def writeArduinoOnMatrix():
    """Displays the letters of "Arduino" one after the other."""
    for letter in range(7):
        for row in range(5):
            lc.setRow(0, row, letters[letter * 5 + row])
        delay(delaytime1)
    for row in range(5):
        lc.setRow(0, row, byte(0))
    delay(delaytime1)


def rows():
    """Blinks a pattern on every row; row n blinks n+1 times."""
    for row in range(8):
        delay(delaytime2)
        lc.setRow(0, row, 0b10100000)
        delay(delaytime2)
        lc.setRow(0, row, byte(0))
        for i in range(row):
            delay(delaytime2)
            lc.setRow(0, row, 0b10100000)
            delay(delaytime2)
            lc.setRow(0, row, byte(0))


def columns():
    """Blinks a pattern on every column; column n blinks n+1 times."""
    for col in range(8):
        delay(delaytime2)
        lc.setColumn(0, col, 0b10100000)
        delay(delaytime2)
        lc.setColumn(0, col, byte(0))
        for i in range(col):
            delay(delaytime2)
            lc.setColumn(0, col, 0b10100000)
            delay(delaytime2)
            lc.setColumn(0, col, byte(0))


def single():
    """Lights every LED in turn; it blinks along with its column number."""
    for row in range(8):
        for col in range(8):
            delay(delaytime2)
            lc.setLed(0, row, col, True)
            delay(delaytime2)
            for i in range(col):
                lc.setLed(0, row, col, False)
                delay(delaytime2)
                lc.setLed(0, row, col, True)
                delay(delaytime2)


def loop():
    writeArduinoOnMatrix()
    rows()
    columns()
    single()
