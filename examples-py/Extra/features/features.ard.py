"""Exercises most of the supported subset; compiled in the integration test (not meant to run on hardware)."""
from Servo import Servo

LED = 13
SCALE = 2.5
GREETING = "hi"
pins = [2, 3, 4]
readings: list[int] = [0, 0, 0]
big = 100000
mask = 0xF0
t_last: "unsigned long" = 0
ticks: volatile[int] = 0
name = "py-ard"
servo = Servo()


def average(a: int, b: int) -> float:
    return (a + b) / 2


def clamp(value: int, low: int = 0, high: int = 255):
    if value < low:
        return low
    elif value > high:
        return high
    return value


def describe(x: int) -> str:
    kind = "even" if x % 2 == 0 else "odd"
    return f"{x} is {kind}"


def setup():
    Serial.begin(9600)
    servo.attach(9)
    for p in pins:
        pinMode(p, OUTPUT)
    print("ready", end="")
    print()
    print("values:", 1, 2.5, sep=", ")


def loop():
    global t_last, ticks
    now = millis()
    if now - t_last < 500:
        return
    t_last = now
    total = 0
    for i in range(len(pins)):
        readings[i] = analogRead(i)
        total += readings[i]
    for i in range(10, 0, -2):
        total -= i
    while True:
        ticks += 1
        if ticks > 3 and not (ticks == 7):
            break
        else:
            continue
    if 0 < total <= 1000:
        level = total // 4
    else:
        level = 255
    level = clamp(level)
    servo.write(level % 180)
    ratio = average(total, level)
    power = 2 ** 10
    shifted = (mask >> 4) & 0x0F | 1 << 2
    message = describe(total) + "!"
    if message:
        print(message, ratio, power, shifted)
    msg2 = GREETING + " " + name
    print(msg2, len(msg2), int("42") + 1, str(SCALE))
    x = -total ** 2 + abs(-3)
    print(x, big, LED, SCALE * 2, total / 3)
    digitalWrite(LED, HIGH if ticks % 2 else LOW)
