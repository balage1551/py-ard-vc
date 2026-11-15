# Python port of examples-c/Lesson 12 DHT11 Temperature and Humidity Sensor/DHT11_Example/DHT11_Example.ino
# Prints temperature and humidity from a DHT11 every few seconds.
# Needs the kit library DHT (libs/DHT.zip, which contains dht_nonblocking).
from dht_nonblocking import DHT_nonblocking, DHT_TYPE_11

DHT_SENSOR_PIN = 2

dht_sensor = DHT_nonblocking(DHT_SENSOR_PIN, DHT_TYPE_11)

temperature = 0.0
humidity = 0.0
measurement_timestamp: ulong = 0


def setup():
    Serial.begin(9600)


def measure_environment() -> bool:
    """Polls the sensor (keeping its state machine alive); True when a new measurement is available."""
    global measurement_timestamp
    # measure once every four seconds
    if millis() - measurement_timestamp > 3000:
        if dht_sensor.measure(byref(temperature), byref(humidity)):
            measurement_timestamp = millis()
            return True
    return False


def loop():
    if measure_environment():
        print(f"T = {temperature:.1f} deg. C, H = {humidity:.1f}%")
