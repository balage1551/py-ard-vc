# Python port of examples-c/Lesson 16 GY-521 Module/MPU-6050/MPU-6050.ino
# Reads the MPU-6050 accelerometer/gyro over I2C and prints the X and Y acceleration.
import Wire

MPU_addr = 0x68  # I2C address of the MPU-6050

AcX: int16_t = 0
AcY: int16_t = 0
AcZ: int16_t = 0
Tmp: int16_t = 0
GyX: int16_t = 0
GyY: int16_t = 0
GyZ: int16_t = 0


def setup():
    Wire.begin()
    Wire.beginTransmission(MPU_addr)
    Wire.write(0x6B)  # PWR_MGMT_1 register
    Wire.write(0)     # set to zero (wakes up the MPU-6050)
    Wire.endTransmission(True)
    Serial.begin(9600)


def read16() -> int:
    """Reads a big-endian 16-bit register pair."""
    return Wire.read() << 8 | Wire.read()


def loop():
    global AcX, AcY, AcZ, Tmp, GyX, GyY, GyZ
    Wire.beginTransmission(MPU_addr)
    Wire.write(0x3B)  # starting with register 0x3B (ACCEL_XOUT_H)
    Wire.endTransmission(False)
    Wire.requestFrom(MPU_addr, 14, True)  # request a total of 14 registers
    AcX = read16()  # 0x3B, 0x3C
    AcY = read16()  # 0x3D, 0x3E
    AcZ = read16()  # 0x3F, 0x40
    Tmp = read16()  # 0x41, 0x42
    GyX = read16()  # 0x43, 0x44
    GyY = read16()  # 0x45, 0x46
    GyZ = read16()  # 0x47, 0x48
    print(f"AcX = {AcX} | AcY = {AcY}")
    # print(f" | AcZ = {AcZ} | Tmp = {Tmp / 340.00 + 36.53} | GyX = {GyX} | GyY = {GyY} | GyZ = {GyZ}")
    delay(333)
