# Python port of examples-c/Lesson 32 Controlling Stepper Motor With Remote/With_Remote/With_Remote.ino
# VOL+ on the IR remote turns the stepper one revolution clockwise, VOL- counterclockwise.
# Needs the kit library IRremote (libs/IRremote.zip).
from Stepper import Stepper
from IRremote import IRrecv, decode_results

STEPS = 32      # steps per revolution of the internal shaft
Steps2Take = 0  # 2048 = one revolution of the output shaft
receiver = 12   # signal pin of the IR receiver

# motor driver pins IN1, IN2, IN3, IN4 in the sequence 1-3-2-4
small_stepper = Stepper(STEPS, 8, 10, 9, 11)
irrecv = IRrecv(receiver)
results = decode_results()


def setup():
    irrecv.enableIRIn()  # start the receiver


def loop():
    global Steps2Take
    if irrecv.decode(byref(results)):  # have we received an IR signal?
        if results.value == 0xFFA857:  # VOL+ pressed
            small_stepper.setSpeed(500)  # max seems to be 500
            Steps2Take = 2048  # rotate CW
            small_stepper.step(Steps2Take)
            delay(2000)
        elif results.value == 0xFF629D:  # VOL- pressed
            small_stepper.setSpeed(500)
            Steps2Take = -2048  # rotate CCW
            small_stepper.step(Steps2Take)
            delay(2000)
        irrecv.resume()  # receive the next value
        for pin in [8, 9, 10, 11]:  # motor coils off
            digitalWrite(pin, LOW)
