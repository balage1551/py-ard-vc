# Python port of examples-c/Lesson 13 Analog Joystick Module/Analog_Joystick/Analog_Joystick.ino
# Prints the joystick switch state and X/Y positions once per second.

SW_pin = 2  # digital pin connected to the switch output
X_pin = 0   # analog pin connected to X output
Y_pin = 1   # analog pin connected to Y output


def setup():
    pinMode(SW_pin, INPUT)
    digitalWrite(SW_pin, HIGH)
    Serial.begin(9600)


def loop():
    print("Switch: ", digitalRead(SW_pin))
    print("X-axis:", analogRead(X_pin))
    print("Y-axis:", analogRead(Y_pin))
    print("\n")
    delay(1000)
