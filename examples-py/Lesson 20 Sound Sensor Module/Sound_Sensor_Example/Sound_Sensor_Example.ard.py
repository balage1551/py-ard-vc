# Python port of examples-c/Lesson 20 Sound Sensor Module/Sound_Sensor_Example/Sound_Sensor_Example.ino
# Prints the analog sound level (watch it in a serial plotter) and lights the
# built-in LED when the sensor's digital output triggers. Adjust the sensitivity
# with the screw on the sensor's blue potentiometer.

sensorAnalogPin = A0   # Sound Sensor analog output
sensorDigitalPin = 7   # Sound Sensor digital output
analogValue = 0
digitalValue = 0
Led13 = 13             # built-in LED (labelled L)


def setup():
    Serial.begin(9600)  # the Serial Monitor/Plotter must use the same speed
    pinMode(sensorDigitalPin, INPUT)
    pinMode(Led13, OUTPUT)


def loop():
    global analogValue, digitalValue
    analogValue = analogRead(sensorAnalogPin)
    digitalValue = digitalRead(sensorDigitalPin)
    print(analogValue)

    if digitalValue == HIGH:
        digitalWrite(Led13, HIGH)
    else:
        digitalWrite(Led13, LOW)

    delay(50)  # don't overwhelm the serial interface
