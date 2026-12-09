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
