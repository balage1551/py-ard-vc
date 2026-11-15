# Python port of examples-c/Lesson 8 Ball Switch/Ball_Switch/Ball_Switch.ino
# The LED on pin 13 lights while the tilt (ball) switch on pin 2 is closed.

ledPin = 13


def setup():
    pinMode(ledPin, OUTPUT)
    pinMode(2, INPUT)
    digitalWrite(2, HIGH)  # enable the internal pull-up


def loop():
    digitalVal = digitalRead(2)
    if digitalVal == HIGH:
        digitalWrite(ledPin, LOW)
    else:
        digitalWrite(ledPin, HIGH)
