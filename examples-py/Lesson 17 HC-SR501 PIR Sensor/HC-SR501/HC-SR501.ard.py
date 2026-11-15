# Python port of examples-c/Lesson 17 HC-SR501 PIR Sensor/HC-SR501/HC-SR501.ino
# The LED on pin 13 follows the PIR motion sensor output on pin 7.

ledPin = 13  # LED on pin 13 of the Arduino
pirPin = 7   # input from the HC-SR501

pirValue = 0  # last PIR reading


def setup():
    pinMode(ledPin, OUTPUT)
    pinMode(pirPin, INPUT)
    digitalWrite(ledPin, LOW)


def loop():
    global pirValue
    pirValue = digitalRead(pirPin)
    digitalWrite(ledPin, pirValue)
