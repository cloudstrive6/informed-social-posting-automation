# Flat space: the writer and builder pair for Shorts (2026-12-15)

From 2026-12-12 to 2026-12-14 the AI shot planner used 38 Claude starts and 9 of 13 pieces stopped at it, after their
script, fact check and paid voice had passed (docs/FLAT-AI-USAGE.md). Shorts no longer use it. The writer returns a strict
format, and code (`src/flat/build.ts`) turns that format and the voice's word times into the shot plan. Long videos keep the
AI planner for now, and so does a Short whose script was written before this format.

## The writer's format

The spoken words are written once, as numbered `lines`, one sentence each. Each scene names its framework beat, and its text
is its lines joined, so the two can never differ. Each line lists the pictures that show it (one for each shot it may need):
a `world`, and a `subject` or "". The answer schema lists the catalogue's own names, so nothing else can be chosen. `audit`
is the writer's own count. Code counts again, and refuses an audit whose sentences or scenes are wrong.

Code checks the format inside the writer's own tries (`lineProblems`), and each refusal names its line and rule:

- every line is exactly one sentence, numbered in order, of at most 22 words;
- a line of 8 words or more has 2 pictures in different worlds (the last line is one shot, so it needs one);
- a world that shows one part of the body, or a subject, is named by its scene's own words (the kit's `needs`), the world can
  hold the subject, and a subject is never inside a world made of its own parts;
- two lines in a row never share a world or a subject, an organ is never next to a world full of cells, and a Short uses
  at least 5 worlds;
- an action word the kit acts out ("walk") has its subject, and "empties" is refused, because only a part the builder
  doesn't use can act it out;
- the last scene is one line whose first picture has a subject;
- an urgent scene gives its exact `action`, and the safety phrases fit the lengths the kit can show.

## The check before the voice

`builderProblems` then builds the plan with the voice's pace estimated, at a fast, usual and slow pace (0.9, 1 and 1.1 of
the measured pace, with 0.25 s to spare on every scene that has a shortest length). The pace model comes from the 17 real
narrations of 2026-12-09 to 2026-12-15. A script no legal plan can hold is refused with its rule and numbers:
`advice-time`, `new-limits-time`, `warning-time`, `urgent-help-time`, `reward-time`, `answer-time`, `rehook-time`,
`worlds`, `peak` or `shot-time`. When the script passes, the kit's real validator (`validate.mjs`, every frame) checks
the plan built at the usual pace, and its refusal goes back to the writer in the writer's terms (`kitToWriter`). So the
voice is paid for only after a legal plan exists.

## The builder

After the voice, the same code runs on the real word times. It has no AI and no chance in it: the same script and timing
always give the same plans.

- **Cuts.** Every cut is on a word start. The cheapest legal set of cuts is found by trying every pair of word starts. A
  cut is legal only if the kit would accept it: each part's shortest and longest time, a first shot in every scene at
  its first word, 2 s (or 2.4 s) for a shot that brings new limits, one shot for a whole warning, urgent or advice scene,
  one shot for the whole last line, and the peak's word 0.4 s after its shot starts and 1.2 s before it ends. The cost
  prefers one shot per sentence, a split on a new clause, and a change at least every 2 s.
- **The hook set.** The first shot is the money shot (`open`, a fast move). When scene 1's words leave room and a later
  line's picture can be shown under scene 1's limits, 1 or 2 quick foreshadow shots of 0.6 to 1.2 s follow it.
- **Parts.** `open` for the first shot and the start of a new beat, `look` for the rest, never 4 `look` or 3 `open` in a
  row, and the re-hook changes part and world. The safety parts are used whole: `advice` with the advice line, `warning`
  with its whole cause, `urgent-help` with its whole sign and action. They are never split, dropped or emptied.
- **Camera.** Each beat has its own short list of moves from the catalogue. No move twice in a row, none on more than 30% of
  the shots, never 4 close or 4 wide in a row, the re-hook changes the framing, and breathing scenes get steady moves only.
- **Plans.** Up to 8 plans, best first. They differ only in where the music's peak is, in leaving out the foreshadow
  shots, or in whether the last line has its own shot or stays on the advice shot. The kit's validator and the music's
  peak check take the first plan both accept.

If no plan passes, the piece stops at `shots: builder: ...` with the rule. The same script and voice would build the same
plan again, so the slot's next attempt keeps the topic and writes a fresh script.

## What the builder leaves out

It uses 5 of the catalogue's parts: `open`, `look`, `advice`, `warning` and `urgent-help`. In the 53 saved plans of the AI
planner (846 shots), those were 95.5% of the shots; the others (`source`, `follow`, `reveal`, `medicine`, `signal`, `ask`,
`items`, `travel`, `notes`, `chart`) were 38 shots. It puts no words on screen beyond the hook text, the limits, the
captions and the safety phrases; the AI planner put a phrase on 32 of 710 `look` and `open` shots.

## Proof

- `scripts/flat-build-selftest.ts` (part of `flat-make-selftest.ts`): the format, 22 planted format faults and 7 planted
  timing faults each refused with its rule, 60 random scripts inside the bounds that all build a plan the kit's plan
  checks accept at any steady pace in the range (240 builds), and the same with every word and pause up to 6% uneven.
- `scripts/flat-build-replay.ts --dir <saved pieces> --dry [--bounds]` replays saved real pieces through the builder
  and the kit's real validator. On the 17 real pieces of 2026-12-09 to 2026-12-15 that had an approved script and a paid
  voice (2026-12-15):
  - As they were, with no word changed: 6 built a plan with no kit problems on any frame. The other 11 could not be
    planned by anyone, under the kit's own rules: 6 had an advice scene too short for the advice shot, 2 a hook text that
    leaves out its condition, 1 a scene with new limits under 2.4 s, 1 a last line whose only legal place was the advice
    shot, where its subject was too small, and 1 a warning with too short a pause before it for its cause to be fully
    bright. Every one of the 11 had already been voiced.
  - With the writer's new bounds applied (`--bounds`: one calm sentence added to a short advice scene with estimated
    times, an unbuildable hook text emptied, limits of the last scene left out): 12 built. Of the 5 that did not, 4 are
    refused by the check before the voice with their rule (an advice scene of 4.13 s, the word "empties", a 5-word scene
    with new limits, two warnings in a row), and 1 passed that check and was then refused by the kit's end-of-video
    change rule by 0.08 s. So of the 10 scripts the check before the voice accepts, 9 built.
- One real piece (2026-12-09 S23, with its real narration) was built, chosen by the kit's validator and the mixer's peak
  check as the pipeline does, rendered in full (2,310 of 2,310 frames checked), mixed and finished with no problems.

## Known limits

- The kit refuses a Short whose last scene has limits of its own when scene 1 has none (they stay on the last frame, and
  the loop check needs the last frame to match the first). The writer is told to leave the last scene's limits out.
- The kit needs something to change at least every 2 s. At the very end that is the last caption card, so a last card
  that stays up over 2 s is refused. The writer is told to end on a short final phrase, and the check before the voice
  catches it at the estimated pace, but the real pace can still differ.
- A warning's cause must be fully bright before its first caption. When the voice leaves almost no pause before a
  warning scene, the kit refuses it.
