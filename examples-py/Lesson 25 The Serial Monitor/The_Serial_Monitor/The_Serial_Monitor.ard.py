# Python port of examples-c/Lesson 25 The Serial Monitor/The_Serial_Monitor/The_Serial_Monitor.ino
# Type 0-7 in the serial monitor to light that LED (via a 74HC595), x to clear all.

latchPin = 11
clockPin = 9
dataPin = 12

leds: byte = 0


def updateShiftRegister():
    digitalWrite(latchPin, LOW)
    shiftOut(dataPin, clockPin, LSBFIRST, leds)
    digitalWrite(latchPin, HIGH)


def setup():
    pinMode(latchPin, OUTPUT)
    pinMode(dataPin, OUTPUT)
    pinMode(clockPin, OUTPUT)
    updateShiftRegister()
    Serial.begin(9600)
    while not Serial:  # wait until Serial is ready (Leonardo)
        pass
    print("Enter LED Number 0 to 7 or 'x' to clear")


def loop():
    global leds
    if Serial.available():
        ch = Serial.read()
        if ord("0") <= ch <= ord("7"):
            led = ch - ord("0")
            bitSet(leds, led)
            updateShiftRegister()
            print("Turned on LED", led)
        if ch == ord("x"):
            leds = 0
            updateShiftRegister()
            print("Cleared")
