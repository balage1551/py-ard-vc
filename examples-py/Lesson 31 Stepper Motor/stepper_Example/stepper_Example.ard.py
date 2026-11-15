# Python port of examples-c/Lesson 31 Stepper Motor/stepper_Example/stepper_Example.ino
# Turns a 28BYJ-48 stepper one revolution clockwise, then one counterclockwise.
from Stepper import Stepper

stepsPerRevolution = 2048  # steps per revolution of the output shaft
rolePerMinute = 15         # the 28BYJ-48 works at 0..17 rpm

myStepper = Stepper(stepsPerRevolution, 8, 10, 9, 11)  # pins IN1, IN3, IN2, IN4


def setup():
    myStepper.setSpeed(rolePerMinute)
    Serial.begin(9600)


def loop():
    print("clockwise")
    myStepper.step(stepsPerRevolution)
    delay(500)

    print("counterclockwise")
    myStepper.step(-stepsPerRevolution)
    delay(500)
