# Flat space voice: open issues

The flat space narration is made by Gemini's paid voice (`python/flat_voice.py`), and every take is checked by the
pinned Whisper model against the script, word for word. These are known gaps in that check.

## Text matching can't catch a mispronounced name it spells right (2026-12-10)

In the names listen pack (run 48228376158), Whisper wrote "semaglutide" for all 6 takes, including the 3 the owner
rejected by ear. So a take can say a medicine name wrongly and still pass every word check. For now:

- semaglutide is sent to the voice respelled as "sem-uh-GLOO-tide", which the owner preferred (2 of 3 approved takes
  against 1 of 3 written as is);
- spoken lines name at most one medicine, and only from `SPOKEN_NAMES` in `src/flat/settings.ts` (names heard right in
  at least 80% of recorded takes); others are referred to generically;
- every paid take is kept privately for 14 days under `listen/takes/<date>/<piece>/`, so the owner can listen.

Future work: a phoneme-level check of each medicine name, for example a wav2vec2 phoneme model scored against a target
IPA for the name, so a wrong pronunciation fails even when Whisper's spelling is right.

## For Wegovy, Whisper's spelling isn't a reliable signal (2026-12-11)

The owner approved by ear all 9 Wegovy takes he heard across two listens (6 in the names pack, 3 from real run 7), while
Whisper wrote 8 different spellings for them: wegovi, wagovi, wigovie, wegovie, wigovi, wigobi, wagobe and mcgovie. Each one
was added to the approved heard spellings only after he listened, word by word, under the existing rules (none contains
another medicine's name or a dictionary word). A new spelling of a good take still fails the word check until he listens.
Adding spellings one listen at a time only catches up; the phoneme check above is the real fix.
