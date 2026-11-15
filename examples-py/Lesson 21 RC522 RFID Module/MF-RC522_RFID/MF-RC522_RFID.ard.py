# Python port of examples-c/Lesson 21 RC522 RFID Module/MF-RC522_RFID/MF-RC522_RFID.ino
# Reads the UID of a MIFARE card and writes a new UID to a UID-changeable card.
# Wiring (Uno): RST 9, SDA(SS) 10, MOSI 11, MISO 12, SCK 13. Needs the kit library rfid (libs/rfid.zip).
import SPI
from MFRC522 import MFRC522

RST_PIN = 9
SS_PIN = 10

mfrc522 = MFRC522(SS_PIN, RST_PIN)
key = MFRC522.MIFARE_Key()


def setup():
    Serial.begin(9600)
    while not Serial:  # wait for the serial port (ATmega32U4 boards)
        pass
    SPI.begin()
    mfrc522.PCD_Init()
    print("Warning: this example overwrites the UID of your UID changeable card, use with care!")
    # all keys are FFFFFFFFFFFFh at chip delivery from the factory
    for i in range(6):
        key.keyByte[i] = 0xFF


def loop():
    # look for new cards, and select one if present
    if not mfrc522.PICC_IsNewCardPresent() or not mfrc522.PICC_ReadCardSerial():
        delay(50)
        return

    # a card is selected: dump its UID
    print("Card UID:", end="")
    for i in range(mfrc522.uid.size):
        print(" 0" if mfrc522.uid.uidByte[i] < 0x10 else " ", end="")
        Serial.print(mfrc522.uid.uidByte[i], HEX)
    print()

    # set a new UID
    newUid: list[byte] = [0xDE, 0xAD, 0xBE, 0xEF]
    if mfrc522.MIFARE_SetUid(newUid, byte(4), True):
        print("Wrote new UID to card.")

    # halt the card and re-select it so DumpToSerial doesn't get confused
    mfrc522.PICC_HaltA()
    if not mfrc522.PICC_IsNewCardPresent() or not mfrc522.PICC_ReadCardSerial():
        return

    print("New UID and contents:")
    mfrc522.PICC_DumpToSerial(byref(mfrc522.uid))
    delay(2000)
