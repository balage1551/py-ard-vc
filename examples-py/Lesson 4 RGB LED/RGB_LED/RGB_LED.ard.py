# Python port of examples-c/Lesson 4 RGB LED/RGB_LED/RGB_LED.ino
# Fades an RGB LED red -> green -> blue -> red.

BLUE = 3
GREEN = 5
RED = 6

delayTime = 10  # fading time between colours (ms)

redValue = 0
greenValue = 0
blueValue = 0


def setup():
    pinMode(RED, OUTPUT)
    pinMode(GREEN, OUTPUT)
    pinMode(BLUE, OUTPUT)
    digitalWrite(RED, HIGH)
    digitalWrite(GREEN, LOW)
    digitalWrite(BLUE, LOW)


def loop():
    global redValue, greenValue, blueValue

    redValue = 255  # choose a value between 1 and 255 to change the colour
    greenValue = 0
    blueValue = 0

    for i in range(255):  # fades out red, brings green to full
        redValue -= 1
        greenValue += 1
        analogWrite(RED, redValue)
        analogWrite(GREEN, greenValue)
        delay(delayTime)

    redValue = 0
    greenValue = 255
    blueValue = 0

    for i in range(255):  # fades out green, brings blue to full
        greenValue -= 1
        blueValue += 1
        analogWrite(GREEN, greenValue)
        analogWrite(BLUE, blueValue)
        delay(delayTime)

    redValue = 0
    greenValue = 0
    blueValue = 255

    for i in range(255):  # fades out blue, brings red to full
        blueValue -= 1
        redValue += 1
        analogWrite(BLUE, blueValue)
        analogWrite(RED, redValue)
        delay(delayTime)
