# Python version of examples-c/Lesson 5 Digital Inputs/Digital_Inputs/Digital_Inputs.ino
# Button A (pin 9) turns the LED (pin 5) on, button B (pin 8) turns it off.

ledPin = 5
buttonApin = 9
buttonBpin = 8

leds: byte = 0
state: bool = False

def setup():
    Serial.begin(9600)
    pinMode(ledPin, OUTPUT)
    pinMode(buttonApin, INPUT_PULLUP)
    pinMode(buttonBpin, INPUT_PULLUP)
    print("Set up complete.")

def loop():
    global state
    if digitalRead(buttonApin) == LOW and not state:
        digitalWrite(ledPin, HIGH)
        state = True
        print("Turned on")
    elif digitalRead(buttonBpin) == LOW and state:
        digitalWrite(ledPin, LOW)
        state = False
        print("Turned off")

