# Python port of examples-c/Lesson 33 Controlling Stepper Motor With Rotary Encoder/With_Encoder/With_Encoder.ino
# The stepper follows a rotary encoder; pressing the encoder button returns it to the start position.
from Stepper import Stepper

STEPS = 32  # steps per revolution of the internal shaft (2048 for the output shaft)

TurnDetected: volatile[bool] = False       # set by the interrupt handler
rotationdirection: volatile[bool] = False  # CW or CCW rotation

PinCLK = 2  # generates interrupts from the CLK signal
PinDT = 3   # reads the DT signal
PinSW = 4   # reads the push button

RotaryPosition = 0  # stepper motor position
PrevPosition = 0    # previous rotary position
StepsToTake = 0     # how far to move the stepper

# motor driver pins IN1, IN2, IN3, IN4 in the sequence 1-3-2-4
small_stepper = Stepper(STEPS, 8, 10, 9, 11)


def isr():
    """Interrupt handler: runs when CLK goes from HIGH to LOW."""
    global rotationdirection, TurnDetected
    delay(4)  # debounce
    if digitalRead(PinCLK):
        rotationdirection = digitalRead(PinDT) == HIGH
    else:
        rotationdirection = digitalRead(PinDT) == LOW
    TurnDetected = True


def setup():
    pinMode(PinCLK, INPUT)
    pinMode(PinDT, INPUT)
    pinMode(PinSW, INPUT)
    digitalWrite(PinSW, HIGH)  # pull-up resistor for the switch
    attachInterrupt(0, isr, FALLING)  # interrupt 0 is pin 2 on the Arduino UNO


def loop():
    global RotaryPosition, PrevPosition, StepsToTake, TurnDetected
    small_stepper.setSpeed(700)  # max seems to be 700
    if not digitalRead(PinSW):  # button pressed?
        if RotaryPosition != 0:  # move back to the start position
            small_stepper.step(-(RotaryPosition * 50))
            RotaryPosition = 0

    if TurnDetected:  # rotation detected
        PrevPosition = RotaryPosition
        if rotationdirection:
            RotaryPosition = RotaryPosition - 1
        else:
            RotaryPosition = RotaryPosition + 1
        TurnDetected = False  # don't repeat until a new rotation is detected

        if PrevPosition + 1 == RotaryPosition:  # move CW
            StepsToTake = 50
            small_stepper.step(StepsToTake)
        if RotaryPosition + 1 == PrevPosition:  # move CCW
            StepsToTake = -50
            small_stepper.step(StepsToTake)

    for pin in [8, 9, 10, 11]:  # motor coils off
        digitalWrite(pin, LOW)
