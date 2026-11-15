# Python port of examples-c/Lesson 14 IR Receiver Module/IR_Receiver_Module/IR_Receiver_Module.ino
# Prints the name of the button pressed on the kit's IR remote. Needs the kit library IRremote (libs/IRremote.zip).
from IRremote import IRrecv, decode_results

receiver = 11  # signal pin of the IR receiver

irrecv = IRrecv(receiver)
results = decode_results()


def translateIR():
    """Prints the button belonging to the received IR code."""
    code = results.value
    if code == 0xFFA25D:
        print("POWER")
    elif code == 0xFFE21D:
        print("FUNC/STOP")
    elif code == 0xFF629D:
        print("VOL+")
    elif code == 0xFF22DD:
        print("FAST BACK")
    elif code == 0xFF02FD:
        print("PAUSE")
    elif code == 0xFFC23D:
        print("FAST FORWARD")
    elif code == 0xFFE01F:
        print("DOWN")
    elif code == 0xFFA857:
        print("VOL-")
    elif code == 0xFF906F:
        print("UP")
    elif code == 0xFF9867:
        print("EQ")
    elif code == 0xFFB04F:
        print("ST/REPT")
    elif code == 0xFF6897:
        print("0")
    elif code == 0xFF30CF:
        print("1")
    elif code == 0xFF18E7:
        print("2")
    elif code == 0xFF7A85:
        print("3")
    elif code == 0xFF10EF:
        print("4")
    elif code == 0xFF38C7:
        print("5")
    elif code == 0xFF5AA5:
        print("6")
    elif code == 0xFF42BD:
        print("7")
    elif code == 0xFF4AB5:
        print("8")
    elif code == 0xFF52AD:
        print("9")
    elif code == 0xFFFFFFFF:
        print(" REPEAT")
    else:
        print(" other button   ")
    delay(500)  # no immediate repeat


def setup():
    Serial.begin(9600)
    print("IR Receiver Button Decode")
    irrecv.enableIRIn()  # start the receiver


def loop():
    if irrecv.decode(byref(results)):  # have we received an IR signal?
        translateIR()
        irrecv.resume()  # receive the next value
