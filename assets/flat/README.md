# Flat space music and effects

Original music and effects made for InforMed. `python/flat_mix.py` puts them together. No AI music generator was used.

## Sources
- **Music:** real recorded instruments from **VSCO 2: Community Edition** by **Versilian Studios**, under **CC0 1.0** (public domain): marimba, glockenspiel, plucked cellos and violins, and held violins, violas, cellos and basses. Each sample was tuned to A440, its level was evened out, and the slow swell in the held notes was removed. The music was played through sfizz. The hall sound was made in code.
- **Effects:** made in code from pure sine tones at exact A440 pitches, with soft attacks. They have no noise and no low notes.

## Files
| File | What's in it |
|---|---|
| `library.json` | Every part, chord and effect, where it starts, how long it is, and each audio file's SHA-256 |
| `curious-a/b.flac`, `wonder-a/b.flac`, `reassuring-a/b.flac`, `careful-a/b.flac` | Two pieces for each mood |
| `effects.flac` | 30 effects: 5 kinds (`reveal`, `change`, `label`, `peak`, `move`), 3 versions, and 2 sets of notes |

All audio is 48 kHz, 16-bit, stereo, lossless FLAC. The mixer reads it with the Python `soundfile` package (libsndfile's FLAC decoder) and doesn't use ffmpeg. Lossless decoding keeps every join sample-accurate, and the tests check this. Each music part has the same loudness in the phone band (300 to 3,400 Hz), at -42 dB, and so does the loudest 200 ms of each effect.

## Music
Everything is in **G major** at **108.108 bpm in 4/4**. A bar is exactly **106,560 samples** (2.22 s), so any two parts can join on any bar line.

| Part | Bars | Use |
|---|---|---|
| `lead` | 1 | lead-in, can start on any beat |
| `start` | 4 | opening |
| `m1a`, `m1b`, `m2a`, `m2b`, `m3a`, `m3b` | 4 each | three 8-bar middles (`careful` has three 4-bar middles: `m1a`, `m2a`, `m3a`) |
| `m1a.top1`, `m1a.top2` and so on | 4 each | two melody layers for each middle, played one at a time (not in `careful`) |
| `link2`, `link1` | 2, 1 | fill the last few bars before a change, taking turns with `pre` and `lead` |
| `pre`, `peak` | 2, 2 | thinner music before the peak, then the fullest part |
| `calm` | 4 | low and quiet |
| `end` | 2, plus ring | ending for a long video |
| `loop` | 1, plus a held chord | ending for a Short, which rings into its first beat |

Each part starts with 4,800 samples of pre-roll for early notes and ends with at least 79,920 samples (three beats) of ring. Parts are added together, so notes ring over a join and nothing is stretched.

`careful` is for warnings and urgent signs. It has flat held notes, no plucked strings, no low pulse and no bass. Its
marimba notes have no steady beat, and its chords don't settle into a two-bar cycle.

Effects use G, B and D over G, Gadd9, G/B, Em7 and Cmaj7, and A and D over every other chord.
