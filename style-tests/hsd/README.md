# Hero Science Diorama: the film's maker

Makes the film for one Short from a checked script and a finished voice. `.github/workflows/hsd-maker.yml` runs it, and only another workflow can start that. It posts nothing.

1. `make_timeline.py`: word times to line lengths and captions. It stops when the words and the voice do not match, or a label or note would not fit.
   The script may also carry its hook: `hook_text` (words copied from line 1, never from a corrected belief), a `beat` for each line and `rehook: true` on one line. The words are drawn under the label from the first frame and listed as `hook` in `timeline.json`. A line 1 that is over too soon to read them leaves them out. A subject or face behind them, or a re-hook with no new shot, is a look fault: it is sent back to be fixed and never stops a film. Without these fields nothing changes.
2. `maker.mjs write` (Claude, `agent_scenes.md`): a new scenes file for this script, with its own person, place, props and acting. No templates.
3. `round.sh build`: `screen_scenes.py` refuses a bad file, `box.sh` runs it in Blender with no network, keys or repo (`run_scenes.py`, `hsd_lib.py`, `people.py`), `accept.py` takes the result as data only, and `render.mjs` measures and photographs it. A build with faults that is still whole is measured and reviewed too, so each correction gets every fault at once; its faults still block it.
4. `round.sh review` (Claude, `agent_look.md`): an independent look at the pictures, then the verdict. Two corrections at most.
5. `render.mjs clip` in four parts, `assemble.sh` for music, effects and level, `maker.mjs pack` for the six files.

Tests: `box_test.sh` (Linux; attacks the box), `accept_test.py`, `screen_test.py`, `make_timeline_test.py`, `store_test.mjs`, `call_test.mjs` (a slow, stalled or failed Claude call), `signs_test.mjs`, `round_test.sh`, `rules_test.mjs`, `tell_test.mjs`, `build_test.sh` (Blender: arms through things, names on their things and in sight, the hook text, the loop, flicker; `page_test.py` is its small film), `trim_test.sh`, `again_test.sh`, `assemble_test.sh` (the joining step, on a made-up film). The run repeats them before Claude starts.
`people_check.mjs` stops a person who is too close to one in a recent video. `store.mjs` is the maker's own shelf in the private store.
No script, voice or finished film is ever kept here: they come from the private store and leave with the run.

## Third-party files here

| File | Source | Licence |
|---|---|---|
| `fonts/Oswald-Bold.ttf` | Oswald by Vernon Adams | SIL Open Font License 1.1 (`fonts/OFL.txt`) |
| `assets/person_kit.npz` | A bare adult body, its joints and face shapes from MakeHuman's base mesh and targets. No ready-made faces, hair or clothes | CC0 1.0 |
| `audio/music.flac` | This project's own music, recorded instruments from VSCO 2: Community Edition | CC0 1.0 samples |
| three, puppeteer-core (npm) | Rendering | MIT, Apache-2.0 |

Health statements and their sources are checked before the maker is given a script. An AI source check is not medical review.

A film that passed its review and was then lost can be drawn again with no Claude call: start `hsd-again.yml` by hand with the run's shelf, piece, date and mode, within 7 days. It stops if the review was blocking or the new build is not the reviewed one. `hsd-rehearse.yml` tries only the joining step, with no keys.

A refused film's findings are private. `hsd-why.yml`, started by hand with the run's shelf, piece, date and mode within 7 days, prints rule names only; with `tell` ticked it sends every finding and pictures of the faulted shots to the owner's own Telegram chat (`tell.mjs`).

## Known limits (2026-12-28)

Found by the reviewer and left as they are. Each one either stops a build loudly or is left to the picture reviewer.

- A name that is up only while the hook text covers it still counts as shown. It gets a look fault and a correction, never a stop.
- A name on a very thin tube whose middle is out of the frame is refused when the sign stands a little clear of it. Put the sign on the tube, or bring its middle into the frame.
- A table top under 10 cm thick: a hand sent to the top itself, or below it, can stop the build. Aim the hand a centimetre or more above the top.
- A lamp that blinks by changing size, and two materials that flicker in turn, are not measured. The picture reviewer has to catch them.
- A forearm sunk about 1 cm into a surface gives no warning; nearly 2 cm does.
- A sign in the empty middle of a ring, or between two far-apart parts of one group, counts as on its thing.
- Chopping on a board, or reaching over a table edge, can give a warning about a finger. It never stops a film.
