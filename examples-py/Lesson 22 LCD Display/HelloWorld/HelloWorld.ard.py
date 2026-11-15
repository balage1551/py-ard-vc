# Python port of examples-c/Lesson 22 LCD Display/HelloWorld/HelloWorld.ino
# Shows "Hello, World!" and the seconds since reset on a 16x2 LCD.
from LiquidCrystal import LiquidCrystal

# LCD interface pins: RS, E, D4, D5, D6, D7
lcd = LiquidCrystal(7, 8, 9, 10, 11, 12)


def setup():
    lcd.begin(16, 2)  # columns, rows
    lcd.print("Hello, World!")


def loop():
    lcd.setCursor(0, 1)  # column 0, line 1 (the second row; counting starts at 0)
    lcd.print(millis() // 1000)  # seconds since reset
