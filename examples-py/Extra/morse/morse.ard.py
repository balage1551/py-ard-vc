# Plays a text as Morse code on an LED, over and over.
# Letters (A-Z, upper or lower case), digits and spaces are played; other characters are skipped.
# Each letter and its code are also printed to the serial monitor.

TEXT = "Hello World"   # the message
WPM = 12               # speed in words per minute
LED_PIN = LED_BUILTIN  # the LED to blink (LED_BUILTIN is the on-board LED, pin 13 on the UNO)

UNIT = 1200 // WPM     # length of a dot in milliseconds (standard "PARIS" timing)

# Morse codes of A-Z, then 0-9
CODES: list[str] = [
    ".-", "-...", "-.-.", "-..", ".", "..-.", "--.", "....", "..", ".---",  # A-J
    "-.-", ".-..", "--", "-.", "---", ".--.", "--.-", ".-.", "...", "-",    # K-T
    "..-", "...-", ".--", "-..-", "-.--", "--..",                           # U-Z
    "-----", ".----", "..---", "...--", "....-",                            # 0-4
    ".....", "-....", "--...", "---..", "----.",                            # 5-9
]


def code_for(ch: int) -> str:
    """The Morse code of a character, or "" if it has none."""
    if ord("a") <= ch <= ord("z"):
        ch -= ord("a") - ord("A")  # lower case → upper case
    if ord("A") <= ch <= ord("Z"):
        return CODES[ch - ord("A")]
    if ord("0") <= ch <= ord("9"):
        return CODES[26 + ch - ord("0")]
    return ""


def flash(units: int):
    """One dot (1 unit) or dash (3 units), followed by the 1-unit gap inside a letter."""
    digitalWrite(LED_PIN, HIGH)
    delay(units * UNIT)
    digitalWrite(LED_PIN, LOW)
    delay(UNIT)


def play_letter(code: str):
    for i in range(len(code)):
        if code.charAt(i) == ord("-"):
            flash(3)
        else:
            flash(1)
    delay(2 * UNIT)  # gap between letters: 3 units, 1 of them already waited by flash()


def setup():
    pinMode(LED_PIN, OUTPUT)


def loop():
    print(TEXT)
    for i in range(len(TEXT)):
        ch = TEXT.charAt(i)
        if ch == ord(" "):
            delay(4 * UNIT)  # gap between words: 7 units, 3 of them already waited after the letter
        else:
            code = code_for(ch)
            if code:
                print(" ", ch, code)
                play_letter(code)
    delay(7 * UNIT)  # pause before the message starts again
