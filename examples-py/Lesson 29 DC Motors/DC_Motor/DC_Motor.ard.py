# Python port of examples-c/Lesson 29 DC Motors/DC_Motor/DC_Motor.ino
# Exercises a DC motor through an L293D: back and forth, fast/slow stop, PWM speeds.

ENABLE = 5
DIRA = 3
DIRB = 4


def setup():
    pinMode(ENABLE, OUTPUT)
    pinMode(DIRA, OUTPUT)
    pinMode(DIRB, OUTPUT)
    Serial.begin(9600)


def loop():
    # back and forth
    print("One way, then reverse")
    digitalWrite(ENABLE, HIGH)  # enable on
    for i in range(5):
        digitalWrite(DIRA, HIGH)  # one way
        digitalWrite(DIRB, LOW)
        delay(500)
        digitalWrite(DIRA, LOW)  # reverse
        digitalWrite(DIRB, HIGH)
        delay(500)
    digitalWrite(ENABLE, LOW)  # disable
    delay(2000)

    # fast/slow stop
    print("fast Slow example")
    digitalWrite(ENABLE, HIGH)  # enable on
    digitalWrite(DIRA, HIGH)  # one way
    digitalWrite(DIRB, LOW)
    delay(3000)
    digitalWrite(ENABLE, LOW)  # slow stop
    delay(1000)
    digitalWrite(ENABLE, HIGH)  # enable on
    digitalWrite(DIRA, LOW)  # the other way
    digitalWrite(DIRB, HIGH)
    delay(3000)
    digitalWrite(DIRA, LOW)  # fast stop
    delay(2000)

    # PWM: full speed, then slower, then full again
    print("PWM full then slow")
    digitalWrite(DIRA, HIGH)  # one way
    digitalWrite(DIRB, LOW)
    for speed in [255, 180, 128, 50, 128, 180, 255]:
        analogWrite(ENABLE, speed)
        delay(2000)
    digitalWrite(ENABLE, LOW)  # all done
    delay(10000)
