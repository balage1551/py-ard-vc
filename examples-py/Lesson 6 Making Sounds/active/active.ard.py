# Python port of examples-c/Lesson 6 Making Sounds/active/active.ino
# Drives an active buzzer at two alternating frequencies.

buzzer = 12  # pin of the active buzzer


def setup():
    pinMode(buzzer, OUTPUT)


def loop():
    while True:
        # one frequency
        for i in range(80):
            digitalWrite(buzzer, HIGH)
            delay(1)
            digitalWrite(buzzer, LOW)
            delay(1)
        # another frequency
        for i in range(100):
            digitalWrite(buzzer, HIGH)
            delay(2)
            digitalWrite(buzzer, LOW)
            delay(2)
