# Python port of examples-c/Lesson 10 Ultrasonic Sensor Module/SR04_Example/SR04_Example.ino
# Prints the distance measured by an HC-SR04 once per second. Needs the kit library HC-SR04 (libs/HC-SR04.zip).
from SR04 import SR04

TRIG_PIN = 12
ECHO_PIN = 11

sr04 = SR04(ECHO_PIN, TRIG_PIN)


def setup():
    Serial.begin(9600)
    delay(1000)


def loop():
    distance = sr04.Distance()
    print(distance, "cm", sep="")
    delay(1000)
