# Python port of examples-c/Lesson 16 QMI-8658 Module/QMI8658C-arduino/QMI8658C-arduino.ino
# Prints the QMI8658C accelerometer, temperature and gyro values every 50 ms.
# Needs the kit library QMI8658C (libs/QMI8658C.zip).
from QMI8658C import QMI8658C, QMI8658C_readBytes, AccX_L, AccY_L, AccZ_L, TEMP_L, GyrX_L, GyrY_L, GyrZ_L
import I2Cdev

_QMI8658C = QMI8658C()

cmd: list[uint8_t] = [AccX_L, AccY_L, AccZ_L, TEMP_L, GyrX_L, GyrY_L, GyrZ_L]
cmdStr: list[str] = ["  AcX:", "  AcY:", "  AcZ:", "  Tmp:", "  GyX:", "  GyY:", "  GyZ:"]
Test_time: ulong = 0  # timestamp of the last output


def setup():
    Serial.begin(9600)
    _QMI8658C.QMI8658C_dveInit()


def loop():
    global Test_time
    if millis() - Test_time > 50:
        for i in range(7):
            print(cmdStr[i], end="")
            if i == 3:
                print(QMI8658C_readBytes(cmd[i]) // 256 - 5.2, end="")  # temperature
            else:
                print(QMI8658C_readBytes(cmd[i]), end="")
            print("  |", end="")
        print()
        Test_time = millis()
