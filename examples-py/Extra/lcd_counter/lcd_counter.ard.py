# Reference example from the plan: counts up on a 16x2 LCD, LED on pin 13 shows odd/even.
from LiquidCrystal import LiquidCrystal

lcd = LiquidCrystal(12, 11, 5, 4, 3, 2)
counter = 0

def setup():
    lcd.begin(16, 2)
    pinMode(13, OUTPUT)

def loop():
    global counter
    lcd.setCursor(0, 1)
    lcd.print(counter)
    if counter % 2 == 0:
        digitalWrite(13, HIGH)
    else:
        digitalWrite(13, LOW)
    counter += 1
    delay(1000)
