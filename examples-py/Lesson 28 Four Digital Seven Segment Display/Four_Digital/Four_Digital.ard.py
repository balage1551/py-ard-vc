# Python port of examples-c/Lesson 28 Four Digital Seven Segment Display/Four_Digital/Four_Digital.ino
# Shows 1..F on a four-digit seven-segment display through a 74HC595.

latch = 9   # 74HC595 pin 9 STCP
clock = 10  # 74HC595 pin 10 SHCP
data = 8    # 74HC595 pin 8 DS

# segment patterns for 0-9, A-F and blank
table: list[byte] = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F, 0x77, 0x7C,
                     0x39, 0x5E, 0x79, 0x71, 0x00]


def setup():
    pinMode(latch, OUTPUT)
    pinMode(clock, OUTPUT)
    pinMode(data, OUTPUT)


def Display(num: byte):
    digitalWrite(latch, LOW)
    shiftOut(data, clock, MSBFIRST, table[num])
    digitalWrite(latch, HIGH)


def loop():
    for n in range(1, 16):
        Display(n)
        delay(500)
