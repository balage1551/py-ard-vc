# Python port of examples-c/Lesson 19 Real Time Clock Module/DS1307_Example/DS1307_Example.ino
# Sets the RTC to the compile time and prints the date and time every second.
# Needs the kit library DS3231 (libs/DS3231.zip).
import Wire
from DS3231 import DS3231, RTCDateTime

clock = DS3231()
dt = RTCDateTime()


def setup():
    Serial.begin(9600)
    print("Initialize RTC module")
    clock.begin()
    # manual: clock.setDateTime(2016, 12, 9, 11, 46, 00)
    # Send the sketch's compile time to the Arduino. This runs at every restart:
    # comment it out to keep the time stored in the DS3231 module.
    clock.setDateTime(__DATE__, __TIME__)


def loop():
    global dt
    dt = clock.getDateTime()
    print(f"Raw data: {dt.year}-{dt.month}-{dt.day} {dt.hour}:{dt.minute}:{dt.second}")
    delay(1000)
