# Flat space: the writer and builder pair for Shorts (2026-12-15)

From 2026-12-12 to 2026-12-14 the AI shot planner used 38 Claude starts and 9 of 13 pieces stopped at it, after their
script, fact check and paid voice had passed (docs/FLAT-AI-USAGE.md). Shorts no longer use it. The writer returns a strict
format, and code (`src/flat/build.ts`) turns that format and the voice's word times into the shot plan. Long videos keep the
AI planner for now, and so does a Short whose approved script was saved before this format (a draft without `lines`). A
Short that stopped inside its script step is rewritten in the new format on its next try.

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
- the advice scene's first line is the advice line, word for word, and the advice shot shows that line by identity;
- the last scene is one line whose first picture has a subject;
- an urgent scene gives its exact `action`, and the safety phrases fit the lengths the kit can show.

## The check before the voice

`builderProblems` then builds the plan with the voice's pace estimated, at a fast, usual and slow pace (0.9, 1 and 1.1 of
the measured pace, with 0.25 s to spare on every scene that has a shortest length). The pace model comes from the 17 real
narrations of 2026-12-09 to 2026-12-15. A script no legal plan can hold is refused with its rule and numbers:
`advice-time`, `new-limits-time`, `warning-time`, `urgent-help-time`, `reward-time`, `answer-time`, `rehook-time`,
`worlds`, `peak` or `shot-time`.

When the script passes, the kit's real validator (`validate.mjs`, every frame) checks plans built on estimated word
times at the usual pace, then at a fast read (0.9) and a slow read (1.1), one validation after another and never side by
side (`beforeVoiceProblems`). At each pace it sees the first 4 plans of the same list the build after the voice uses
(`builderPlans`, 12 asked for), behind the same filter: a plan code refuses (`builtPlanProblems`: the shot rules and the
edit rules) never reaches the kit, and counts as refused. So it can't accept a plan the build wouldn't make. The kit is
asked about one plan at a time and a pace is done at its first accepted plan. A pace with no plan the kit accepts
goes back to the writer in the writer's terms (`kitToWriter`): how many words the advice scene needs, how many words a
limit text must lose, which warning scene's limits to change. A word the voice can't read doesn't switch this check off.
Each refused try's reasons are saved beside it (`try-N-refused.json`).

A validator that never finished is not a refusal. That is exit 2, a "FAILED" line (the kit or its browser crashed), a
run stopped at its time limit, or exit 1 with no "PROBLEM" line (`kitAnswer`). It is run once more. If it still doesn't
finish, the step pauses with the reason `tool` and the next run checks the same try again: no writer call is made, and
nothing is saved against the try. The same holds for the build after the voice, where the script and the paid voice
stay. The pause keeps its start counted, so a check that can never finish stops the piece at the step's start limit.
What the validator printed is kept in the piece's private folder (`logs/validate-down.txt`).

A rule that pulls both ways reaches the writer as one message with both ends (`wordWindow`): the fewest and the most
words that fit a fast and a slow read, or how many letters longer the same words may be when the window is narrower
than one word. This covers the advice shot (from the builder's own rule and from the kit's bright time) and a warning
or urgent scene's one shot.

**The fast and the slow read have a grace (2026-12-15).** A refusal that only the fast or the slow read gives stands
only when it is still there half way back to the usual pace, at 0.95 or 1.05 (`EDGE_GRACE`, `insidePace`). This holds
for the kit's check only: `builderProblems` keeps the full fast and slow read, since its length rules are what makes a
plan exist at every steady pace in the band, and its messages give the exact words that fit. The usual pace is never eased, the kit's rules are unchanged, and
the check after the voice, on the real word times, is as strict as before. Why: the estimate is no finer than that. In
the 6 voiced Shorts whose timing was at hand, the advice scene ran 0.83 to 1.15 of its estimate and the last line 0.87
to 1.22, so a pass at exactly 0.9 promises nothing the voice keeps. Meanwhile it asked the writer to land the advice
scene within about 0.24 s, one word, whenever a warning comes before it. In the first two real runs 4 of 6 scripts were
lost at the script step, one of them on its last try for an advice line bright for 3.48 s of 3.5 at the fast read. The
writer still hears a standing refusal in the words of the full fast or slow read, so its fix aims at the middle.

**The end of the video (2026-12-15).** The kit wants a change at least every 2 s. Captions don't count as one. During
the last line the only change is the last shot's camera, and which of its moves count depends on the line's length to
within a few frames. So when the kit refuses a plan only because the end stands still, the same plan is tried with each
other camera move its last shot may take (`endMoves`, `endOnly`): at most 3 moves for a plan, those with the other
framing first, on at most 2 plans at a pace, before the writer is asked. Replayed under this cap on 2026-12-16, the
saved draft of the 2026-12-15 Short the moves were added for (S2) still passes on all 3 of its tries. Its third try
passes on a move: at the usual pace the kit refused the plan as built (`tilt-reveal`) and move 1 of 3 (`dolly-in`),
and accepted move 2 of 3 (`fast-push`); its fast and slow reads passed on the first plan. Its first two tries pass
without a move: at the slow read all 3 moves (`fast-push`, `orbit`, `rack-focus`) were refused on both plans, and the
script passed half way back, at 1.05. The build after the voice does the same on the real word times, and notes the move it took.

**Very short words (2026-12-15).** The voice's pace gate counts spoken words a minute (185 to 235), and a script of
very short words is read over it: one Short had all 12 paid takes at 244 to 280. The script step now refuses a Short
under 3.75 letters a spoken word (`shortWordProblems`, `SHORT_WORDS_LEAST`), names the scenes that pull the figure down
and asks the writer to join choppy sentences and use fuller words, without adding length. The voice's gate is
unchanged. Words are counted as the voice says them, as near as code can without the voice's word list: a hyphen or
slash splits a word, an initialism on the voice step's own list (`LETTERS` in `python/flat_voice_text.py`, read from
that file) is said letter by letter ("GLP-1" is 4 words, 6 letters), any other word in capitals is one word ("NOT",
"STOP", "WHO"), a number is said in words and "%" is "percent". The 17 voiced Shorts at hand, lowest first (letters a spoken word, the takes' words a
minute, takes inside the gate): 3.59, 244 to 280, 0 of 12 (the refused one); 3.90, 208 to 250, 4 of 6; 4.14, 209 to
233, 3 of 3; 4.25, 209 to 237, 2 of 3; 4.36, 199 to 218, 3 of 3; 4.38, 186 to 230, 12 of 12; then 11 more from 4.53 to
4.95, none read above 238. The least sits half way between the refused Short and the lowest that had passing takes.
That is one refused script, so the figure is a first setting, to be moved when more takes are in. Of the 53 saved
tries it refuses only that Short's two. The word minimums no longer invite filler: the writer is told that one or two
words over a minimum is enough, and to reach it by saying one more true thing.

**A warning scene's longest length (2026-12-16).** The catalogue lets a warning shot last 16 s, but the kit also wants
new content at least every 6.6 s, and a warning is one shot whose only new content comes about a second in. In a local
run a 24-word warning lasted 8.02 s at the slow read: the kit refused it there, accepted it half way back (7.66 s), and
after a stand-in voice 12% slow (8.62 s) refused all 9 plans. The builder now refuses a warning scene over 7.6 s at the
slow read before the voice (`WARNING_MOST`), with the word window, and the writer is told 13 to 21 words. An urgent
scene has no such cap yet: none has been seen to fail this way.

**Counting the grace.** Each check before the voice writes `grace-try.json` in the piece: the script, whether it
passed, and every pace that passed only by the grace (the pace, where the kit accepted it, and the refusal in the
writer's terms). When such a script reaches the build after the voice, the piece's state gets one note that starts
`graced script: accepted by the kit after the voice` or `graced script: refused by the kit after the voice`, with the
pace and the refused text, and the run report shows it with the piece's other notes. A script the kit accepted at every
pace gets no note. The revisit rule: if 2 of the first 5 graced scripts are refused after the voice, go back to the
strict check at 0.9 and 1.1 (set `EDGE_GRACE` to 0). The grace eases only the kit's own refusal: a pace the builder has
no plan for always goes back to the writer.

What it costs in time: a draft that passes takes 3 validations. The most one try can take is 50: a pace run shows the
kit at most 4 plans and, for 2 of them, 3 other camera moves (4 + 2 x 3 = 10), and there are at most 5 pace runs (the
usual pace, the fast read, half way back from it, the slow read, half way back from it). The build after the voice
takes at most 12 + 2 x 3 = 18. On the build PC one validation took 3 to 4 s (51 validations of 14 real drafts,
2026-12-15) and about 7 s in the 53-try replay with other work on the PC. This hasn't been measured on the cloud
runner.

What this check does not cover:

- The pace band is 0.9 to 1.1 of the fitted pace. Measured on the real narrations, 80% of scenes fall between 0.83 and
  1.15, so a scene, or a whole take, can be outside the band.
- The estimate is one steady pace for the whole script. A real take is uneven from scene to scene.
- The music isn't checked before the voice: the mixer's peak check needs the narration.
- So a script that passes can still fail after the voice. Then the piece stops at shots and its slot writes a fresh script.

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
- **Camera.** Each beat has its own short list of moves from the catalogue. No move twice in a row, no move on more shots
  than 30% of them rounded up (and never fewer than 2 allowed), never 4 close or 4 wide in a row, the re-hook changes the
  framing, breathing scenes get steady moves only, and a slow push or zoom is never offered.
- **Plans.** The builder is asked for 12 plans, best first, and stops adding after the peak that reaches 12; one peak
  adds up to 4, so up to 15 can come back. They differ only in where the music's peak is, in leaving out the foreshadow
  shots, or in whether the last line has its own shot or stays on the advice shot.
- **Choosing one.** Code refuses a plan on the shot rules and on every edit rule but the pace (camera moves, the pictures
  one final check can take, medical spans, foreshadow shots, worlds, the re-hook's change); the pace is written down as
  a note. Then the kit's validator and the music's peak check take the first plan both accept.

How a piece stops at shots:

- **No plan the kit accepts:** `shots: builder: ...` with the rule. The same script and voice would build the same plans
  again, so the slot's next attempt keeps the topic and writes a fresh script.
- **The kit accepts a plan and only the music refuses every peak:** `shots: the music's peak check found no strong enough
  peak ...`. The same script and voice build the same plans, and the mixer answers the same for them: on a real
  narration it gave the same exit code at each of 15 peak times under the first attempt's piece id and the next two
  attempts' ids (the id seeds the order of the music's phrases, and the two ids play the same set). So the slot's next
  attempt keeps the topic and writes a fresh script, as after a `builder:` stop. The AI planner's pieces keep their
  script and voice after this stop, because its next plan may differ.
- **The final checks find a fault in the shots:** the one fix round builds again with the faulted plan left out
  (`shots-faulted.json`), whatever its peak, and takes the next plan the kit and the music accept. With no other plan
  the piece stops at `shots: builder: ...`. No shot planner call is made for a builder Short.

## What the builder leaves out

It uses 5 of the catalogue's parts: `open`, `look`, `advice`, `warning` and `urgent-help`. In the 53 saved plans of the AI
planner (846 shots), those were 95.5% of the shots; the others (`source`, `follow`, `reveal`, `medicine`, `signal`, `ask`,
`items`, `travel`, `notes`, `chart`) were 38 shots. It puts no words on screen beyond the hook text, the limits, the
captions and the safety phrases; the AI planner put a phrase on 32 of 710 `look` and `open` shots.

## Proof

- `scripts/flat-build-selftest.ts` (part of `flat-make-selftest.ts`): the format, 24 planted format faults and 6 planted
  timing faults each refused with its rule, the whole producer with the builder on (final checks, both fix rounds, a
  voice rewording, the quota fallback), 60 random scripts inside the bounds that all build a plan the kit's plan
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
    change rule by 0.08 s. So of the 10 scripts the check before the voice accepted then, 9 built. These 17 scripts were
    altered by `--bounds`, and that check ran the kit at the usual pace only, so the figure says little about new scripts.
- One real piece (2026-12-09 S23, with its real narration) was built, chosen by the kit's validator and the mixer's peak
  check as the pipeline does, rendered in full (2,310 of 2,310 frames checked), mixed and finished with no problems.

- Writer batches on 2026-12-15 (local, writer only, no fact check, nothing paid):
  - 12 saved topics, with the kit checked at the usual pace only: 11 accepted in 25 writer calls (1.7 calls for each
    accepted script). The one refusal was a voice rewording that could never pass (fixed). Checked afterwards, 4 of the
    11 had no legal plan at a fast read: 2 for the advice line's bright time, 1 for a limit text's reading time, 1 for
    a warning that brought new limits.
  - 5 topics (those 4 and the refused one) with the kit checked at all three paces: 3 accepted in 12 calls (2.0 calls
    for each accepted script), each with a legal plan at 0.9, 1.0 and 1.1. The 2 refusals used their 3 tries: both hit
    the warning-with-new-limits rule in the kit's own wording, which the writer now hears in its own terms.

## Known limits

- The advice shot has a narrow window. The advice line must be fully bright for 3.5 s at a fast read, and the shot may
  last at most 6.5 s at a slow one. A calm sentence of 10 to 12 words usually fits both (12 after a warning or urgent
  scene), and a draft can need a try to get there. A refusal names the fewest and the most words that fit, in one message.
- A warning or urgent scene that brings new limits, straight after a scene with other limits, fails the kit's cause rule
  at a fast read. The writer is told to give it the same limits as the scene before, or none.

- The kit refuses a Short whose last scene has limits of its own when scene 1 has none (they stay on the last frame, and
  the loop check needs the last frame to match the first). The writer is told to leave the last scene's limits out.
- The kit needs something to change at least every 2 s, and captions don't count. During the last line the only change
  is the last shot's camera move, about 0.6 s after the line starts, so a last line that lasts more than about 2.7 s
  with its pause (2.73 s was refused by one frame) passes only when a second move happens to count. The writer is told
  to keep the last line to 5 to 8 short words, and code tries the last shot's other camera moves before and after the
  voice. Read from the kit's own list of changes on 4 refused scripts. An earlier note here said the last caption card
  was the change, and the writer was told to end on a short phrase after a comma: that changed nothing.
- When a warning or urgent scene comes straight before the advice scene, the change between them starts only after the
  warning's last caption, and takes about 0.9 s more of the advice shot. The writer is told to make the calm sentence 12
  words there. Putting both scenes in one world removes that change (the advice refusal went away in a test at every
  pace), but the pair then filled over 34% of the video with one world in both scripts tried, so the builder doesn't do
  it.
- A warning's cause must be fully bright before its first caption. When the voice leaves almost no pause before a
  warning scene, the kit refuses it.
