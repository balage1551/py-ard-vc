# Python port of examples-c/Lesson 30 Relay/Relay/Relay.ino
# Switches a motor back and forth through a relay / L293D.

ENABLE = 5
DIRA = 3
DIRB = 4


def setup():
    pinMode(ENABLE, OUTPUT)
    pinMode(DIRA, OUTPUT)
    pinMode(DIRB, OUTPUT)
    Serial.begin(9600)


def backAndForth():
    for i in range(5):
        digitalWrite(DIRA, HIGH)  # one way
        digitalWrite(DIRB, LOW)
        delay(750)
        digitalWrite(DIRA, LOW)  # reverse
        digitalWrite(DIRB, HIGH)
        delay(750)


def loop():
    print("One way, then reverse")
    digitalWrite(ENABLE, HIGH)  # enable on
    backAndForth()
    digitalWrite(ENABLE, LOW)  # disable
    delay(3000)
    backAndForth()
    digitalWrite(ENABLE, LOW)  # disable
    delay(3000)
