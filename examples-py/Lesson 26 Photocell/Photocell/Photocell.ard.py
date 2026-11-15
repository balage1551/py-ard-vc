# Python port of examples-c/Lesson 26 Photocell/Photocell/Photocell.ino
# Shows the light level on eight LEDs (bar graph through a 74HC595).

lightPin = 0
latchPin = 11
clockPin = 9
dataPin = 12

leds = 0


def setup():
    pinMode(latchPin, OUTPUT)
    pinMode(dataPin, OUTPUT)
    pinMode(clockPin, OUTPUT)


def updateShiftRegister():
    digitalWrite(latchPin, LOW)
    shiftOut(dataPin, clockPin, LSBFIRST, leds)
    digitalWrite(latchPin, HIGH)


def loop():
    global leds
    reading = analogRead(lightPin)
    numLEDSLit = reading // 57  # 1023 / 9 / 2
    if numLEDSLit > 8:
        numLEDSLit = 8
    leds = 0  # no LEDs lit to start
    for i in range(numLEDSLit):
        leds = leds + (1 << i)  # sets the i'th bit
    updateShiftRegister()
