# Python port of examples-c/Lesson 24 Eight LED with 74HC595/Eight_LED_with_74HC595_Flash_LED/Eight_LED_with_74HC595_Flash_LED.ino
# Lights eight LEDs one after another through a 74HC595 shift register.

tDelay = 100
latchPin = 11  # ST_CP [RCK] on 74HC595
clockPin = 9   # SH_CP [SCK] on 74HC595
dataPin = 12   # DS [S1] on 74HC595

leds: byte = 0


def updateShiftRegister():
    digitalWrite(latchPin, LOW)
    shiftOut(dataPin, clockPin, LSBFIRST, leds)
    digitalWrite(latchPin, HIGH)


def setup():
    pinMode(latchPin, OUTPUT)
    pinMode(dataPin, OUTPUT)
    pinMode(clockPin, OUTPUT)


def loop():
    global leds
    leds = 0
    updateShiftRegister()
    delay(tDelay)
    for i in range(8):
        bitSet(leds, i)
        updateShiftRegister()
        delay(tDelay)
