# Python port of examples-c/Lesson 27 74HC595 And Segment Display/_75hc/_75hc.ino
# Counts down 9..0 on a seven-segment display driven by a 74HC595.

# LED digit patterns 0-9; bit order Q0..Q7 of the 74HC595 = segments a..g (1 = on)
seven_seg_digits: list[byte] = [
    0b11111100,  # 0
    0b01100000,  # 1
    0b11011010,  # 2
    0b11110010,  # 3
    0b01100110,  # 4
    0b10110110,  # 5
    0b10111110,  # 6
    0b11100000,  # 7
    0b11111110,  # 8
    0b11100110,  # 9
]

latchPin = 3  # ST_CP of 74HC595 (pin 3, latch)
clockPin = 4  # SH_CP of 74HC595 (pin 4, clock)
dataPin = 2   # DS of 74HC595 (pin 2)


def setup():
    pinMode(latchPin, OUTPUT)
    pinMode(clockPin, OUTPUT)
    pinMode(dataPin, OUTPUT)


def sevenSegWrite(digit: byte):
    """Displays one digit on the seven-segment display."""
    digitalWrite(latchPin, LOW)
    shiftOut(dataPin, clockPin, LSBFIRST, seven_seg_digits[digit])
    digitalWrite(latchPin, HIGH)


def loop():
    for digit in range(10, 0, -1):  # count from 9 to 0
        delay(1000)
        sevenSegWrite(digit - 1)
    delay(3000)
