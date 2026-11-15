# Python port of examples-c/Lesson 18 Water Level Detection Sensor Module/Water_level/Water_level.ino
# Prints the water level whenever it changes by more than 10.

adc_id = 0
HistoryValue = 0


def setup():
    Serial.begin(9600)


def loop():
    global HistoryValue
    value = analogRead(adc_id)  # get the ADC value

    if (HistoryValue >= value and HistoryValue - value > 10) or (HistoryValue < value and value - HistoryValue > 10):
        print(f"ADC{adc_id} level is {value}")
        HistoryValue = value
