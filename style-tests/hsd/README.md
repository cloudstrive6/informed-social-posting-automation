# Style test: 3D hero science look

A test of a 3D look for Shorts. It runs only from the `hsd-style-test` workflow on its own branch. It posts nothing and is not part of the daily pipeline.

- `script.json`: the words, shots and sources. `voice_script.json`: the same words in the voice step's contract.
- `main.js`, `index.html`: the scenes (Three.js), drawn frame by frame by `render.mjs` on the processor.
- `make_timeline.py`: word times from the voice step to shot lengths and captions.
- `build_audio.py`, `mix.py`: music, code-made effects and levels.

## Third-party files here

| File | Source | Licence |
|---|---|---|
| `fonts/Oswald-Bold.ttf` | Oswald by Vernon Adams | SIL Open Font License 1.1 (`fonts/OFL.txt`) |
| `assets/person_rigged.glb` | Built with MPFB (MakeHuman) from its bundled base mesh, clothes and hair | CC0 1.0 assets |
| `audio/music.flac` | This project's own music, recorded instruments from VSCO 2: Community Edition | CC0 1.0 samples |
| three, puppeteer-core (npm) | Rendering | MIT, Apache-2.0 |

Health statements in `script.json` list their sources there. An AI source check is not medical review.
