# Python port of examples-c/Lesson 23 Thermometer/Thermometer/Thermometer.ino
# Measures temperature with a thermistor (A0) and shows it in Celsius on a 16x2 LCD.
from LiquidCrystal import LiquidCrystal

tempPin = 0

#                    RS  E  D4  D5  D6  D7
lcd = LiquidCrystal(7, 8, 9, 10, 11, 12)


def setup():
    lcd.begin(16, 2)


def loop():
    tempReading = analogRead(tempPin)
    # Steinhart-Hart equation for the thermistor
    tempK = log(10000.0 * (1024.0 / tempReading - 1))
    tempK = 1 / (0.001129148 + (0.000234125 + (0.0000000876741 * tempK * tempK)) * tempK)  # Kelvin
    tempC = tempK - 273.15  # Kelvin to Celsius
    # for Fahrenheit: tempF = (tempC * 9.0) / 5.0 + 32.0, then lcd.print(tempF) below

    lcd.setCursor(0, 0)
    lcd.print("Temp         C  ")  # or "Temp         F  "
    lcd.setCursor(6, 0)
    lcd.print(tempC)
    delay(500)
