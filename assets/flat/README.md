# Flat space music and effects

Original music and effects made for InforMed. `python/flat_mix.py` puts them together. No AI music generator was used.

## Sources and licence
- **Music:** every piece was composed for this project (notes written in code, in `scripts/flat-music/compose_library.py`)
  and played with real recorded instruments from **VSCO 2: Community Edition** (VS Chamber Orchestra) by **Versilian Studios**:
  https://github.com/sgossner/VSCO-2-CE, **version 1.1.0** (commit `440300901dfe9275fd84e0b7763af1f8443ae62e`). VSCO 2 CE
  is released under **CC0 1.0 Universal** (public domain dedication):
  https://creativecommons.org/publicdomain/zero/1.0/legalcode. No credit is required; we give it anyway. Instruments used:
  marimba, glockenspiel, plucked cellos and violins, and held violins, violas, cellos and basses. The 213 sample files they
  map are listed in [`VSCO_SAMPLES.md`](VSCO_SAMPLES.md).
- **Effects:** made in code from pure sine tones at exact A440 pitches, with soft attacks. They have no noise and nothing
  under 784 Hz. `scripts/flat-music/make_effects.py` makes them, and its `--check` proves the saved file is what it makes.

## How the library was built (2026-12-01; hook effects added 2026-12-08)
1. `scripts/flat-music/calibrate.py` made the job's own copies of the eight VSCO instruments: every sample tuned to A440
   (measured pitch), its level evened out along each velocity layer, and the slow swell taken out of the held strings (each
   held sample starts where its level has settled, and its slow drift is removed, so held notes don't rise and fall).
2. `scripts/flat-music/compose_library.py` wrote the notes of eight pieces (two each for `curious`, `wonder`, `reassuring`
   and `careful`) in G major at 108.108 bpm, humanised them, played each instrument through sfizz (64-sample blocks, which
   avoids the faint clicks of its usual 1,024), added a hall made in code, and mixed them. Each part was cut on exact bar
   lines with its pre-roll and ring, set to the same phone-band level and saved as lossless FLAC with its SHA-256 in
   `library.json`. It uses the music team's own kit (`orch.py`, which turns notes into MIDI, humanises them, runs sfizz and
   mixes), which isn't in this repo, so the script is a record of the method and the notes, not something CI runs. Only its
   paths were changed when it was copied here.
3. `scripts/flat-music/make_effects.py` made the effects. It runs here with numpy, scipy and soundfile only, and the
   mixer's tests run its `--check`.
4. The music team checked every part (bar levels, tone, steps between bars, clicks, tuning, slow swells) with its own
   measuring tools, then with the mixer's tests.

## Files
| File | What's in it |
|---|---|
| `library.json` | Every part, chord and effect, where it starts, how long it is, and each audio file's SHA-256 |
| `curious-a/b.flac`, `wonder-a/b.flac`, `reassuring-a/b.flac`, `careful-a/b.flac` | Two pieces for each mood |
| `effects.flac` | 36 effects: 6 kinds (`reveal`, `change`, `label`, `peak`, `move`, `hook`), 3 versions, and 2 sets of notes |
| `VSCO_SAMPLES.md` | The VSCO 2 CE sample files the instruments use |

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

## Effects
Effects use G, B and D over G, Gadd9, G/B, Em7 and Cmaj7, and A and D over every other chord.

| Kind | Sound | Length |
|---|---|---|
| `label` | one soft bell note | 0.3 s |
| `move` | three quick rising notes | 0.6 s |
| `change` | two or three notes, one after another | 0.75 s |
| `reveal` | a two-note chord that rings | 1.1 s |
| `peak` | a three-note chord with a slow ring | 2.2 s |
| `hook` (2026-12-08) | a quick plucked pick-up on the first word: a soft grace note rising to a brighter one 65 ms later (D6 to G6, G5 to D6 or B5 to G6; or A5 to D6, D6 to A6 or A5 to A6). Always upward and consonant: an attention mark, never a scare, a whoosh or a boom | 0.5 s |

The hook effect is new and hasn't been heard by the owner yet. Like every new sound, it needs the owner's ear before it's
treated as approved.
