# Python port of examples-c/Lesson 7 Passive Buzzer/passive_buzzer/passive_buzzer.ino
# Plays the C major scale on a passive buzzer (pin 8). Needs the kit library pitches (libs/pitches.zip).
from pitches import NOTE_C5, NOTE_D5, NOTE_E5, NOTE_F5, NOTE_G5, NOTE_A5, NOTE_B5, NOTE_C6

# notes in the melody
melody: list[int] = [NOTE_C5, NOTE_D5, NOTE_E5, NOTE_F5, NOTE_G5, NOTE_A5, NOTE_B5, NOTE_C6]
duration = 500  # 500 milliseconds


def setup():
    pass


def loop():
    for note in melody:
        tone(8, note, duration)  # pin 8 plays each note for 0.5 seconds
        delay(1000)
    delay(2000)  # restart after two seconds
