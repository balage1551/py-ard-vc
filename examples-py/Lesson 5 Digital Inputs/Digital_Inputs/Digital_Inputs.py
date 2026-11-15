# Python version of examples-c/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ino
# Button A (pin 9) turns the LED (pin 5) on, button B (pin 8) turns it off.

ledPin = 5
buttonApin = 9
buttonBpin = 8

leds: byte = 0

def setup():
    pinMode(ledPin, OUTPUT)
    pinMode(buttonApin, INPUT_PULLUP)
    pinMode(buttonBpin, INPUT_PULLUP)

def loop():
    if digitalRead(buttonApin) == LOW:
        digitalWrite(ledPin, HIGH)
    if digitalRead(buttonBpin) == LOW:
        digitalWrite(ledPin, LOW)
