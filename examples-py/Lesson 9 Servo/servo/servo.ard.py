# Python port of examples-c/Lesson 9 Servo/servo/servo.ino
# Swings a servo on pin 9 between 30, 90 and 150 degrees.
from Servo import Servo

myservo = Servo()


def setup():
    myservo.attach(9)
    myservo.write(90)  # centre position


def loop():
    for angle in [90, 30, 90, 150]:
        myservo.write(angle)
        delay(1000)
