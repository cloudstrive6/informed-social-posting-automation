# Flat space: the writer and builder pair for Shorts (2026-12-15)

From 2026-12-12 to 2026-12-14 the AI shot planner used 38 Claude starts and 9 of 13 pieces stopped at it, after their
script, fact check and paid voice had passed (docs/FLAT-AI-USAGE.md). Shorts no longer use it. The writer returns a strict
format, and code (`src/flat/build.ts`) turns that format and the voice's word times into the shot plan. Since 2026-12-16
long videos are built the same way (see "Long videos" below). A script that was approved before this format (a draft
without `lines`) keeps the AI planner, Short or long. A piece that stopped inside its script step is rewritten in the new
format on its next try.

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

`builderProblems` then builds the plan with the voice's pace estimated, at the usual pace and at the fastest and the
slowest read the voice step accepts for this script (`paceBand`, below), with 0.25 s to spare on every scene that has a
shortest length. The pace model comes from the 17 real narrations of 2026-12-09 to 2026-12-15. A script no legal plan can hold is refused with its rule and numbers:
`advice-time`, `new-limits-time`, `warning-time`, `urgent-help-time`, `reward-time`, `answer-time`, `rehook-time`,
`worlds`, `peak` or `shot-time`.

When the script passes, the kit's real validator (`validate.mjs`, every frame) checks plans built on estimated word
times at the usual pace, then at the fastest and the slowest read, one validation after another and never side by
side (`beforeVoiceProblems`). At each read it sees the first 4 plans of the same list the build after the voice uses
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

**The pace band comes from the voice gate (2026-12-16).** The voice step refuses a take outside 185 to 235 words a
minute (`SPEED` in `python/flat_voice.py`, read from that file by `voiceGate`). It counts the larger of the written and
the spoken word count over the time from the first word's start to the last word's end, and a Short is one take. So a
script's estimated words a minute, counted the same way, give the fastest and the slowest read any accepted narration
of it can have, as scales of the estimate: words a minute / 235 and words a minute / 185 (`paceBand`). A script the
estimate puts at 226 is checked from 0.961 to 1.222, and one at 207 from 0.88 to 1.119. The checks before the voice run
at the usual pace (the estimate, kept inside the band) and at those two extremes (`READS`, `readPaces`). `builderProblems`
and the kit's check use the same three reads, and a refusal at any of them stands: every one is a read the voice can
deliver.

This replaced a fixed band of 0.9 to 1.1 with a grace half way back (a refusal at 0.9 or 1.1 stood only if the kit
also refused at 0.95 or 1.05). The grace had a rule for ending it: 2 of the first 5 graced scripts refused after the
voice. A local run met it. One of the two was refused at 198 words a minute, inside the gate; the other at 243, a pace
the gate refuses anyway. The fixed band was also in the wrong place for most scripts: the estimate put the saved
drafts at 203 to 248 words a minute (median 216), where the gate's slow end is 1.10 to 1.34 of the estimate, and the 6
voiced Shorts of the builder format were read at 205 to 219 words a minute, 1.00 to 1.11 of their estimates.

One scene can stray from the whole read. On those 6 Shorts the advice scene ran 0.83 to 1.15 of its estimate and the
last line 0.87 to 1.22, with the whole read inside the gate. These two scenes carry the narrowest rules, so they alone
get a margin. Since 2026-12-16 the advice scene is checked at its stray on top of the band (`SCENE_STRAY`: 0.83 of the
fast read, 1.15 of the slow read), and the last line at 1.22 at the slow read whenever the band's own slow read is less
(`SCENE_SLOW`). This is possible only because the advice scene is now two shots (below): one shot of 4.55 to 6.5 s
could not take a ratio of about 1.8 between its fastest and slowest read. The check before the voice also builds at
the plain fast and slow reads and at 11 whole paces between them, because a plan's world shares move with its cuts: a
random script built at both ends and not at 0.864 of 0.847 to 1.077.

**The advice scene in two shots (2026-12-16).** The advice shot is cut at the first word start at least 4.55 s into
the scene that leaves 1.45 to 6 s before the next scene, and the rest of the calm words show on a calm `look` shot
(`adviceSplit`, `adviceCut`). The advice shot stays 4.55 to 6.5 s and shows the advice line by identity; the look shot
shows the first picture of the calm sentence the cut falls in that is not `consult` or `space` (the advice part's own
worlds), with no new text. A scene the builder can cut is always cut. After a warning or urgent scene the cut is the last legal word instead of
the first, because the change from that scene takes more of the advice shot (a stand-in voice found the advice line
bright for 3.15 s of 3.5 on the first legal cut after a warning; with the last one, that script built at all 8 paces). The check before the voice asks, over 13 paces
of the advice scene from the fast read at 0.83 to the slow read at 1.15, that each has a legal shape: the advice shot
alone (with the last line's fit when the next scene is last) or a cut, and the same function decides after the voice.
The writer gives the advice line and then about 16 to 18 calm words in one or two sentences (about 7 to 9 s of scene
at the usual pace), with pictures by the usual rules, never in `consult` or `space`. Old drafts with one calm sentence
of 10 or 11 words in `consult` still build as one advice shot when that fits: they can't be cut (no other picture), and
are judged by the one-shot rule alone. The 189 words a minute floor (`adviceWpmLeast`) is gone with the one-shot rule.

The kit's real validator (plan checks and every frame) on a fixture with 18 calm words, the advice scene's pace varied
and nothing else: at 0.72 and 0.8 (5.30 and 5.89 s) one shot; at 0.9 to 1.47 (6.63 to 10.83 s) the advice shot 4.62 to
4.89 s and the look shot 2.01 to 5.93 s, all accepted on the first plan. The kit's change, read-time and text rules
accept a look shot of up to 6 s with its camera move.

What the strict band costs, measured on 2026-12-16 with the real validator and nothing paid:

- The 4 scripts of the local survival run, which the old check accepted (2 by the grace). Now 1 is accepted and 3 go
  back to the writer before the voice: one for the advice scene's length at the slowest read (6.97 s of 6.5), one for
  its 24-word warning, and one because the kit finds the advice line bright for 3.33 s of 3.5 at the fastest read.
  After a stand-in voice at 0.85, 1.0 and 1.12 of the estimate and at each script's own two extremes (20 builds), the
  accepted script built at all 5 paces. Of the refused three, the first two are the ones the build after the voice had
  refused at a pace inside the gate (3 builds, at 188 to 203 words a minute), so every such build is now caught before
  the voice. The third built at all 4 of its paces inside the gate and failed only at 243 words a minute: for that
  script the check before the voice is stricter than the stand-in voice needed.
- The 53 saved tries of 25 drafts, all written to the old band's word counts. As written, 3 tries pass (3 drafts): 30
  are refused for the advice scene's length alone, because the slow end of the band is further out than 1.1. With the
  calm sentence set to the word count that refusal names, and nothing else changed, 25 tries pass and 16 of 25 drafts
  have a passing try (under the old band and its grace: 31 tries, 22 drafts). The other refusals: a warning scene's
  length (6), a limit text's reading time (5), the advice line's bright time at the fastest read (2), the last line
  (2), and rules that don't depend on pace. The writer's word counts were moved to fit the new band (then 10 or 11 words for
  the calm sentence, since replaced by the two-shot advice scene, 14 to 21 for a warning, 17 or more for an urgent scene, 11 or more with new limits), from the
  windows these tries gave.
- A writer batch on the new counts (2026-12-16, local, the real writer, writer only, nothing paid; 6 saved topics, 16
  writer calls): 5 of 6 accepted within 3 calls (1 try and 2 fixes), in 1, 2, 2, 3 and 3 calls; the sixth used its 3
  calls on the kit's "text-fits" refusal of the same lines and was accepted on a fresh start in 2 more calls. The 9
  refusals of the first 3-call runs: the advice scene's length 3, the kit's text-fits 3 (one topic), a word the voice
  can't say with a picture subject 1, a limit text's reading time at the fastest read 1, the hook title's reading time 1.
  After a stand-in voice with uneven scene paces (ordinary scenes 0.80 to 1.20, the advice scene 0.83 to 1.15, the last
  line 0.87 to 1.22) at each script's fastest, usual and slowest read, 4 of the 6 built at every pace the gate accepts. 2
  were refused at their fastest deliverable read (228 to 235 words a minute), both on the advice scene: its line bright
  for 3.28 and 3.47 s of 3.5 (one script, two paces), and its shot 4.53 s of 4.55 (the other). In two of the three
  builds the stand-in read the advice scene faster than the band's fast read (0.89 against 0.969, 0.86 against 0.904);
  in the third it read it at 1.00 against 0.969, but a warning comes straight before that advice scene and the pause
  between them was read short. The fast read's 0.45 s margin didn't cover either. So the band is hittable, but the
  advice scene's fast side is not yet safe after the voice.

**The end of the video (2026-12-15).** The kit wants a change at least every 2 s. Captions don't count as one. During
the last line the only change is the last shot's camera, and which of its moves count depends on the line's length to
within a few frames. So when the kit refuses a plan only because the end stands still, the same plan is tried with each
other camera move its last shot may take (`endMoves`, `endOnly`): at most 3 moves for a plan, those with the other
framing first, on at most 2 plans at a read, before the writer is asked. Replayed under this cap on 2026-12-16, the
third try of the saved draft of the 2026-12-15 Short the moves were added for (S2) passes on a move: at the usual pace
the kit refused the plan as built (`tilt-reveal`) and move 1 of 3 (`dolly-in`), and accepted move 2 of 3
(`fast-push`). Under the pace band of 2026-12-16 all 3 of its tries are first refused for the advice scene's length (its
calm sentence has 12 words, and 10 fit); with that sentence at 10 words all 3 pass, the third again on move 2 of 3, and
the fastest and slowest reads pass on the first plan. The build after the voice does the same on the real word times,
and notes the move it took.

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

**Very long words and sound-alike joins (2026-12-17).** A Short of very long words stopped with no good take: several
paid takes were read under the gate's pace, and nearly all were heard wrong at three joins. So the script step now also
refuses, before the paid voice: a Short over 5.2 letters a spoken word (`SHORT_WORDS_MOST`, about half way between the
highest Short with passing takes and that one); a medicine name that starts with a "w" straight after "know" (`wNameJoins`,
the measured case only); a possessive "'s" straight before an "s" sound (`possessiveJoins`); and "worse scarring",
heard as "worsening". Measured on the saved Short drafts: each refuses only that one script. A plain plural before an
"s" word is common in Shorts voiced with good takes, so it isn't refused. The take checks are unchanged.

**A note and the words beside it name one thing (2026-12-17).** A booked Short was stopped by the follow-up trust
check: a note naming one hormone was on screen over a caption describing another, so a viewer with the sound off would
read the wrong name. Three earlier, cheaper checks now catch that class; the follow-up's own ruling is unchanged. Before
the paid voice, the script step refuses a scene whose note (its limits, or the hook text over scene 1) names a hormone while
its spoken words set another hormone apart ("another hormone", "unlike the hormone ...", and since review 19 "next to",
"in addition to" or "plus" a hormone) without naming one the note names (`labelNameProblems`). A note naming only medicines is left out (words about a hormone under a medicine's name are accurate), and so are words
about the same hormone the note names, which is often one that may not be spoken (a note giving its name over words
that describe it). "With" and "and" don't set a hormone apart: a saved Short voiced with good takes used "with" for the
same hormone its note named. A note naming two hormones over words about "another hormone" naming neither is refused, since a viewer can't
tell which name is meant. When the shots are chosen, each plan is checked the same way over the seconds each note is
up, which run to the end of its scene's last shot and so can reach the next scene's words (`planNoteProblems`,
`labelTimeProblems`; that note was still up into the next scene). The builder leaves such plans out and picks another;
only when every plan has it does the shots step stop, before the post and the render, with SAME_PLANS (the slot keeps
the topic and writes a fresh script). The AI planner gets it back as a problem to fix. The render step keeps the same
check as a last guard (`noteProblems`). And the gate's trust check now gets a frame at each note's start and at each
caption that starts while a note is up (`noteTimes`). Of the saved Short drafts, only that one is refused.

**A must-fix to the shots that gives its seconds (2026-12-17).** The fix round's shots for a builder Short used to leave
out only the faulted plan itself, so on 2026-12-17 the next plan moved only the music's peak, showed the same picture at
the faulted seconds, and was refused again after more post calls, a render and a round of check calls. Now every plan
that shows, at a must-fix's seconds (`checkFaultSeconds`: the finding's own time, a frame time such as "frame at 1.35 s", or an explicit range
such as "7.15-8.45 s" or "between 7.15 and 8.45 s"; a length or a gap such as "the 4 s shot" gives nothing), what the faulted plan showed there is left out too
(`showsCheckFault`, the same comparison as the render's pixel faults). When none is left, the shots step stops before any
post, render or check call, with SAME_PLANS in its reason, so the slot keeps the topic and writes a fresh script. On a
copy of that piece every plan showed the same at the faulted seconds, so it would have stopped there. Should-fixes leave
nothing out.

**A warning scene's longest length (2026-12-16).** The catalogue lets a warning shot last 16 s, but the kit also wants
new content at least every 6.6 s, and a warning is one shot whose only new content comes about a second in. In a local
run a 24-word warning lasted 8.02 s at a read 10% slow: the kit refused it there, accepted it at 5% slow (7.66 s), and
after a stand-in voice 12% slow (8.62 s) refused all 9 plans. The builder now refuses a warning scene over 7.6 s at the
slowest read before the voice (`WARNING_MOST`), with the word window, and the writer is told 14 to 21 words.

The same rule holds for an urgent scene, but ends another stretch (2026-12-16, the builder's fixture with one scene
stretched, 4 plans a length, the kit's real validator). The urgent-help shot shows its sign at the start, changes its
phone part way through the sign, and shows its action text when the action is said, so the stretch that runs out is the
one from the action's first word to the next scene. With the action last the scene passed at every length tried, up to
10.77 s; with the action early it passed with 7.22 s after the action and was refused for "no new content" with 8.25 s.
The warning's cap on the whole scene would have refused scenes the kit accepts, so instead the stretch after the action
is capped at the kit's own 6.6 s at the slowest read (`URGENT_AFTER_ACTION`, `actionWord`), and the writer is told to
say the action last.

What it costs in time: a draft that passes takes 3 validations. The most one try can take is 30: a read shows the kit
at most 4 plans and, for 2 of them, 3 other camera moves (4 + 2 x 3 = 10), and there are 3 reads. In the 53-try replay
of 2026-12-16 the most one try took was 10, and all 53 took 60 (147 with the calm sentence mended). The build after the
voice takes at most 12 + 2 x 3 = 18. On the build PC one validation took 3 to 4 s (51 validations of 14 real drafts,
2026-12-15) and about 7 s in a 53-try replay with other work on the PC. This hasn't been measured on the cloud
runner.

What this check does not cover:

- The band covers every whole read the voice gate accepts, by the estimate's own word count. A single scene can still
  stray further than what is checked: measured on the real narrations, 80% of scenes fall between 0.83 and 1.15 of
  their estimate, and only the advice scene and the last line have a margin of their own.
- The estimate is one steady pace for the whole script, but for those two scenes at the slow read. A real take is
  uneven from scene to scene.
- The music isn't checked before the voice: the mixer's peak check needs the narration.
- So a script that passes can still fail after the voice. Then the piece stops at shots and its slot writes a fresh script.

## The builder

After the voice, the same code runs on the real word times. It has no AI and no chance in it: the same script and timing
always give the same plans.

- **Cuts.** Every cut is on a word start. The cheapest legal set of cuts is found by trying every pair of word starts. A
  cut is legal only if the kit would accept it: each part's shortest and longest time, a first shot in every scene at
  its first word, 2 s (or 2.4 s) for a shot that brings new limits, one shot for a whole warning, urgent or advice scene,
  one shot for the whole last line, and the peak's word 0.4 s after its shot starts and 1.2 s before it ends. The cost
  prefers one shot per sentence, a split on a new clause, and a change at least every 2 s. A sentence whose one picture
  has no subject is never cut in two, and two shots in a row in one place, neither with a subject, are refused
  (`same-place`): the kit's film shows them as one place, and the camera jumps to the new move in one frame, which the
  render's pixel check refuses and the validator can't see (2026-12-15, the same rule as for long videos).
- **The hook set.** The first shot is the money shot (`open`, a fast move). When scene 1's words leave room and a later
  line's picture can be shown under scene 1's limits, 1 or 2 quick foreshadow shots of 0.6 to 1.2 s follow it.
- **Parts.** `open` for the first shot and the start of a new beat, `look` for the rest, never 4 `look` or 3 `open` in a
  row, and the re-hook changes part and world. The safety parts are used whole: `advice` with the advice line, `warning`
  with its whole cause, `urgent-help` with its whole sign and action. They are never split, dropped or emptied.
- **Camera.** Each beat has its own short list of moves from the catalogue. No move twice in a row, no move on more shots
  than 30% of them rounded up (and never fewer than 2 allowed), never 4 close or 4 wide in a row, the re-hook changes the
  framing, breathing scenes get steady moves only, and a slow push or zoom is never offered. A shot beside another in its
  own place never takes the hand-held move: the kit's film starts and stops its sway in one frame.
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

## Colours (2026-12-16)

Two of the render's look checks judge the whole video's colour, and both refused Shorts whose every frame had passed
(the 2026-12-15 survey: S13 at the usual pace, t12 at the usual and the slow pace). Both are now answered before a frame
is rendered.

- **Places outside the palette (`film-palette`).** The kit picks one of 3 palette variants from the video's id, and some
  places are drawn in a colour family more than two steps from the rest of the video in some variant.
  `src/flat/kit/tests/palette-places.mjs` measures it with the kit's own drawing and checks: for every variant, every backdrop
  the format may use and two framings, a test video visits every place in turn, and a second set visits every place with each subject it
  holds. A place the check refuses in any of them is in `OFF_PALETTE_PLACES` (`src/flat/build.ts`): from 2026-12-16
  to 2026-12-26 only `drifting-cells` (variant 1 on the fat-cells backdrop, family 3: it takes the backdrop's colour).
  Since 2026-12-26 the fat-cells backdrop is for long videos only (`formats` in the catalogue: its cells stood bigger than
  a person or an organ behind other places, and the anatomy check refused the Shorts that used it), so the list is empty
  and `drifting-cells` is offered again. A Short's
  builder never uses a listed place, the writer isn't offered it, and a picture that names it gets the reason in the writer's terms.
  The numbers are saved in `src/flat/kit/tests/palette-places.json`.
  - The owner approves places as they are drawn, after seeing their frames, on the check's own exception list
    (`PALETTE_ALLOWED` in `src/flat/kit/lib/film.mjs`), which exempts that place's own settled shots and nothing else
    (an approved place never sets the video's main family): `muscle-fibres` (2026-12-15) and, in Shorts, `fat`,
    `inside-stomach` and `liver-tissue` (2026-12-16, "for now"). Before that the measure refused `inside-stomach`
    (variant 0, every backdrop, family 9 against the video's 6), `liver-tissue` (variant 0 every backdrop, and variant 2 in
    one framing, families 9 and 10) and `fat` (variant 1, family 11). `drifting-cells` on the fat-cells backdrop was not
    approved. Another place is approved by adding its name there and measuring again.
  - Topics that lose a picture: none since 2026-12-26 (before that, every topic lost the drifting cells).
- **One colour all the way through (`film-colours`).** The check reads one frame every 2 s and needs a second group of
  colour beside the ink-teal and blue. Whether a plan has it depends on how long its warmer pictures stay on screen and
  in which variant, so no list of places predicts it: on the survey's saved plans, a passing Short (t02) had no picture
  that lifts a cool video by itself, and a refused one (t12) had two pictures with some warm colour. So the kit's check
  (`validate.mjs`) now draws those same frames, about 15 to 20, and measures them with the render's code
  (`src/flat/kit/lib/colours.mjs`), in about 1 s. After the voice a plan it refuses is skipped and the builder's next plan
  is taken; before the voice, with no plan left, the writer is told: `colours: the whole video would be one colour ...`
  with the pictures that carry the most colour outside the ink-teal and blue (`ACCENT_PICTURES`, measured by the same
  tool: at least 40 patches a settled look outside hue families 4 to 8 in at least two variants; a first setting):
  kitchen fruit, hot drink, jug, meal, small cup, soup, toast and water, and organ-space
  brain and gut.
- **Kept current.** The builder's self-test checks that both lists in `build.ts` equal `palette-places.json`, and when
  any file the measure rests on has changed since (the page, the font, the catalogue, the film checks, the tool), it
  fails at once until the file is saved again with `node src/flat/kit/tests/palette-places.mjs --save` (about 35
  minutes); `FLAT_REMEASURE=1` makes the self-test measure instead.
- **Long videos** (reported only, their builder doesn't read this yet): on the 16:9 frame the same measure (one framing) refuses `inside-gut` in every
  variant and `drifting-cells` on the fat-cells backdrop in variant 2. The fat-cells backdrop's scale fault (cells bigger than a
  person or an organ) is the same drawing in 16:9 and is open until long videos start. Also open until then: with the
  list empty, long drafts are offered `drifting-cells` again, and a long video about fat still gets the fat-cells
  backdrop, where the measure refuses that place in variant 2.

## What the builder leaves out

It uses 5 of the catalogue's parts: `open`, `look`, `advice`, `warning` and `urgent-help`. In the 53 saved plans of the AI
planner (846 shots), those were 95.5% of the shots; the others (`source`, `follow`, `reveal`, `medicine`, `signal`, `ask`,
`items`, `travel`, `notes`, `chart`) were 38 shots. It puts no words on screen beyond the hook text, the limits, the
captions and the safety phrases; the AI planner put a phrase on 32 of 710 `look` and `open` shots.

## Proof

- `scripts/flat-build-selftest.ts` (part of `flat-make-selftest.ts`): the format, 25 planted format faults and 6 planted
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
- `node src/flat/kit/tests/pops-replay.mjs [filter] [--keep <dir>]` renders in full, one after another, the 7 saved Short
  plans (`src/flat/kit/tests/pops/`, stand-in word times, from the 2026-12-15 survey) that the render's pixel check once
  refused, each with `why.txt`. A plan passes when it renders clean, or, with `expect.txt`, when its only refusals are
  exactly those lines: 2 plans of t12 are now refused by the validator's colour check before any frame is rendered
  (see Colours), and that is their only refusal. On 2026-12-16 all 7 passed, b13-1 clean with the muscle exception. About 3 minutes a plan; run it by hand before a kit change goes for review.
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

## A render the pixel check refuses (2026-12-16)

The kit's pixel checks run on drawn frames, so nothing before the render can see them. In a local run 6 of 7 builder
Shorts were refused there by `pixel-pop`, each at one second of the video, and the slot's next attempt rebuilt the same
plan from the same script and voice, met the same refusal and gave the slot up.

The render step (`render` in `src/flat/make.ts`) now reads the refusal from what the render printed (`renderRefusal`:
every `PROBLEM pixel-...` line with a time, once a second), maps each second to the shots on screen then (`onScreen`:
every shot within 0.5 s of the refused stretch, so both sides of a change; a whole-video line such as `pixel-dull` or
`pixel-frozen` covers its whole stretch, from its start for its frame count, not only its start), and saves the refused plan with them in `render-faults.json`,
one entry a second, before anything else. Only a refusal made of pixel lines alone takes this path: when any `PROBLEM`
line is another check, or a pixel line has no time, another plan would answer only part of it, so the piece stops as
for any other render failure (2026-12-16 review, which also found that only the first pixel second was kept). The guard leans on the kit's own order: `render.mjs` prints at most 30 `PROBLEM` lines and pushes its frame, film and palette lines before the whole-video pixel lines, so a line of another check is always among those printed (a self-test pins that order). It then builds again, in the same step: `builtShots` leaves out every plan that shows the same shots at
a refused second, so the builder's next plan with another camera move or another picture there is taken, checked by
the kit and the music as always, and rendered. How plans are chosen and ordered is unchanged (`builderPlans`).

It can't loop. Every refusal leaves out at least the plan it refused, and the step stops after at most the builder's
plans (`PLANS_MOST`). When no plan shows anything else at the refused second, or none of those left passes the kit and
the music, the piece stops with a reason that starts "builder: the render's pixel check refused", and its slot keeps
the topic and writes a fresh script (`reuseOf`), as after a music-only stop. A render that fails with no pixel line
(a crash, a timeout, another check) stops the piece as before, and so does a Short the AI planner made. Faults are
kept for one script and voice: a fault found on another leaves no plan out.

What it costs: one more render for each refused plan, in the same job, and each needs the render step's 30 minutes
before the job's deadline (otherwise the piece pauses with the fault saved, and the next run builds the other plan).
After a plan is changed this way the shots step (no AI) and the post text run once more, because their records name the
old plan. The post text stays an input of `shots.json` on purpose (checked 2026-12-16): the post writer chooses the
cover's shot from the plan's shots (`shots_for_the_cover`), and `postProblems` refuses a cover shot the plan doesn't
have, so a new plan can need another cover. The cost, per repaired render: one more `flat-post` call (the self-test
counts exactly 2 for a piece with one repair), and time in the job. Both steps need the "claude" key, so the local step
that repaired the render stops there; the job's "Final checks" step runs them, the render step (which renders nothing
again: the video it would make is the one it just made from the same files, `render-of.json`), mix, finish, cover and
technical check move to the fix round's local step, and the final checks to the fix round's last step. A piece whose
final checks then ask for a fix round has no step left for it in that job, and goes on in the next run. Narrowing the
post's input to the cover's own fields (shot id, scene and part) would avoid the call when those don't change; that is
a proposal, not built. Not measured: how often another plan passes the real
pixel check. The tests use a stand-in render that refuses a given second.

## Checks that warn and checks that block

Since 2026-12-16 (the owner: "Yes, warn only", and "do not block production/publishing") a finding that is only about
how a video looks never stops a piece. The list is `LOOK` in `src/flat/kit/lib/look.mjs`; `render.mjs` and `validate.mjs`
take `--look warn`, which the producer passes after the voice and on every writer try but the first. A warning is saved
with the piece (`state.warnings`, "look: <check>: <what was measured>"), printed as a WARN line, sent as an alert,
counted in the run summary ("Queued with warnings", a "warn" run, never a failed one) and given to the next video's
lessons.

- Warn (how it looks): pixel-pop, pixel-glow, pixel-frozen, pixel-texture, pixel-dull, pixel-loop, pixel-busy; film-fixed,
  film-still, film-fill, film-empty, film-move, film-change, film-fresh, film-colours, film-palette; pop, repeat,
  transitions, look, one-note, loop, change, camera, no-rhythm, even-fade, headline, frame0, reward, subject-size,
  on-word, in-frame. The cover: a cover the kit refuses, or one that after the post writer's tries still has more than
  4 words, repeats the title, gives the answer away or names a shot that doesn't exist, is replaced by a fixed cover of
  the script's own words (`postCoverFallback` in the post step, `cover.mjs --fallback` in the cover step), with a
  warning. The render never refuses a plan for a look-only finding, so the builder's "no other plan" stop now comes only
  from a blocking finding.
- Block (false, unsafe, misleading, unreadable or broken): pixel-blank, pixel-contrast, pixel-covered, pixel-limits,
  onscreen, all-frames, read-time, under-label, captions, caption-clear, cause-first, text-cut, text-size, text-contrast,
  text-overlap, text-fits, text-source, text-shots, wipe-label, note-early, limits, advice, correction, medicine-still,
  molecule, molecule-overlap, countable, scale-note, organ-cells, co2-place, vessel-entry, wrong-place, chart, trend,
  equal-pair, banned, panels, full-screen, blink, joined, hits; the topic, fact, medical and trust checks; the voice's
  words and timing; the file checks (frames, size, fps, length); no cover at all; a check that couldn't run; on the
  cover, plain words, never, advice to act and a medicine name (any name, on a fixed cover). blink, joined, the music's
  peak check ("no strong enough peak") and the final checks' fault in the shots ("no other plan") block until the owner
  rules on them.

### Should-level findings of the final checks, and the one fix round (2026-12-17)

The owner ruled on 2026-12-17 (NZ), asked "Should should-fix medical findings warn and let a finished Short book when
their fix fails?": "Yes, warn and book". The setting is `flatSpace.shouldFindings` in `config/channel.json`, committed as
`"warn"`. Only exactly `"warn"` means warn; anything else, a missing value included, means `"block"`, the rule before
that day, so a damaged value never loosens a check (`src/flat/settings.ts` `shouldFindings`).

- The script's own fact check follows it too (the owner, 2026-12-29: "Yes, warn only"). When a should-level finding is
  all that is left after the last draft, the script goes on, and the finding is a warning for the owner and the next video
  (`make.ts` `onlyShouldLeft`). A must-fix, a HOLD, a claim that isn't supported or checked, a medicine action, a care
  value or a gap in the check's record stops it as before. So does a must-fix of an earlier draft that no later check
  called settled, or one that only the round's first reply named (`mustsSettled`).
- Always blocking, whatever the setting: must-level findings of the medical, trust, anatomy, picture and copy checks;
  should-level findings of the copy check; the copy check's facts, trust and cover rules; a trust rule that didn't pass,
  and a missing or repeated fixed-list line or rule; a medicine action; an unanswered earlier finding; a check that gave
  no result or was for other files (a medical part or a trust fixed-list line that failed with no finding of its own
  counts as no result); any technical or broken-file fault; every cover safety rule. Copy should-fixes still get the one
  fix round on a kept copy; if it fails, the finished set comes back and the piece stops, naming the finding.
- `"warn"`: a should-level finding of the medical or trust check (`WARN_CHECKS` in `src/flat/kept.ts`) gets the one fix
  round when its fix needs no new voice (the shots or the post text). A should-fix to the spoken words never buys a
  voice. If the fix round can't clear it, or it needs a voice, it becomes a warning (`state.warnings`, "checks: ..."),
  and the piece books from its finished set. When that check's result has should-fixes and no must-fix, a
  medical part that didn't pass warns, except sources_and_claims: no finding names the claim it is about, so it warns
  only beside a medical should-fix whose target is the spoken words ("script") or no element ("none"), and otherwise
  blocks (`MEDICAL_PAIRED_PARTS`, review 14). A trust fixed-list line warns only for title_matches, cover_matches or
  opening_matches, and only beside a should-fix about the same element in the same result: for the title and cover, a
  should-fix to the post text whose place ("line") names the title or the cover (or the thumbnail, the cover's place on YouTube) in a plain word; for the opening, one to
  the script or shots (`TRUST_WARN_LINES` and `repeatsLine` in `src/flat/checks.ts`). Without that pair it blocks. Every other
  failed trust line (safety, copied_work, privacy, ai_label, platform_rules, channel_never_list) always blocks, and a
  check result with a must-fix beside its should-fixes blocks. Warnings reach the owner's
  alerts, the run summary and the next video's lessons; the gate writes `gate.json` with result `WARN`, which scoring
  and release accept only while nothing in it blocks under the setting of that time. The ruling is the owner's, on
  2026-12-17 NZ: first for the medical check ("Yes, warn and book"), then, asked whether the trust check's should-fixes
  (likely to mislead) should also warn and let a finished Short book, "Yes, trust warns too".
- `"block"`: a should-level finding that the one fix round doesn't clear stops the piece, as before.

How the fix round works since then (`src/flat/kept.ts`, `src/flat/checks.ts` gate):

- Before the fix round starts, the finished set (every file of the piece: script, voice, timing, shots, post, silent
  picture, mix, final video, cover, finish report, check results, and its step records) is copied to `kept/`. The final
  video and cover leave the working folder, so the fix round's finish writes a final of its own; each final's bytes still
  never change (run 49955095501: a fix round's finish could never write over the earlier final).
- A fix round that fails at any step, pauses because it can't be paid for, or can't run puts the kept set back, whole,
  and the gate judges that set.
- A should-level finding that asks the spoken words to name something the voice rules don't allow (a hormone or medicine
  that isn't in `SPOKEN_NAMES`) is never sent to the writer: it is judged as it stands. A must-level one keeps its normal
  handling. A finish-only run never buys a voice, and
  the gate knows that before any rewrite.
- A piece skipped after its voice and finished video, on older code, continues once per code version from its last
  finished set, ahead of any replacement for its slot (`src/flat/plan.ts` `retryable`). When a fix round on older code
  wrote over that set, the pull step brings back the last finished set from the saved versions
  (`src/flat/store.ts` `restoreFinishedSet`); if a saved file can't be read, that piece stops, named, once. Only on that
  path do the older fix round's shot and post fixes go on, on a kept copy, while its script fixes stand; when one of
  its script findings would block anyway, nothing more is spent.
- While a piece with a finished video continues on new code (retryable), that run plans no new pieces
  (`src/flat/plan.ts` `finishedFirst`), so topic planning can't use the starts it needs; the planned "finished pieces
  first" reserve inside the daily cap will replace this. Each run a piece holds planning is recorded
  (`planning-holds/` in the private store), and a piece holds it for at most two runs (`HOLD_RUNS`), so a pull that
  keeps failing before the piece continues can't stop new topics for ever. A finished piece paused in the middle of its
  fix round (a usage hold, Claude's limit or time) holds planning the same way, within the same two runs (`midFixRound`).
- A piece still paused at the end of a make job on its last day in the 14-day planning window (`DAYS_BACK`) ends with a
  named skip ("ageing out: ..."), so it never just disappears from planning (`lastDayStop`, run by the save step). One
  that gets no make job that run (its kind off, the format paused, a finish-only run) is ended the same way by plan-push
  (`agedOut`, review 14).
- A finished piece only continues on new code while it can still do something (`canStillAct`): it never used its fix
  round, or a fix round from older code is still there to continue. A piece whose fix round fell back to the finished set
  before the gate stays stopped. One the gate stopped after its fix round keeps its once-per-code retry, but only goes
  back to the gate, which judges the saved check results with the rules that run now and starts no AI, so a rule change
  can book it; it never holds planning (`regateOnly`, review 14).
- The score card still says `trust_gate: "pass"` for a piece booked on a WARN gate: the private kit's scoring tool
  checks that value, so writing "warn" would need a kit change (not made).

## Known limits

- S31 (2026-12-16) stopped at the voice's finished-narration check, "a scene doesn't start and end with its sound": scene
  s4 (10.805 to 14.755 s, ending on "meals") had no speech in its last 100 ms by the speech mask, though its last word's
  time ran to 14.755 s; the next scene started at 15.08 s, and the other 9 scenes passed. It was one take, so no join was
  involved. It looks like the word-time and speech-mask edges disagreeing on a soft final sound, but that isn't measured:
  the kept take is private. The check is unchanged; the owner decides on measuring that take.
- The cover (2026-12-16, first real run on main: S1 and S3 stopped at the cover after their voice, render, mix and finish
  were made). The post writer chose cover words that weren't in the script, and once the first shot, and nothing checked
  them before the cover step. Now: the post step draws each candidate cover with the real `cover.mjs` and gives its
  problems back to the writer while it has tries, but never stops on them; the cover step runs
  `cover.mjs --fallback cover-fallback.json`, which, when the writer's cover is refused, draws a cover of the script's own
  words on a shot that may be a cover, at most 12 tries, held to every kit cover rule. The words come only from the
  producer (`coverFallbackWords` in words.ts): 2 to 4 words in a row from a plain scene, never starting mid-thought or
  ending on a linking word, a verb or an -ly word, each checked by the post's cover rules. A run from mid-sentence must
  be a noun phrase (no verb), so a claim is never cut from its subject; only a sentence's or the hook's own start may
  hold a verb. A plain-words, never, act or medicine-name problem (any medicine name, even a declared one, and any drug
  class or receptor name such as GLP-1) rejects the words outright. Words that only repeat the
  title or give the answer away go in a second tier, tried only after the first, and are used with a second warning
  (the owner's ruling: packaging, not false or unsafe). The kit spreads its 12 draws over the word choices and shots
  (word i with shot j in order of i + j). The piece goes on with a warning that names the refused rules and the shot used; later checks, the release and the
  score read the cover actually drawn (`postAsMade`). A piece with no cover that passes still stops. A piece skipped at
  the cover on older code continues once on newer code from the cover step (`RETRY_GATES` and `retryable` in plan.ts,
  `continueRetry` in the make job's pull), with no voice bought and no render made again; never twice on one code. The
  fallback's words are plain, true and the script's own, but they are not a crafted cover line.
- Look changes in the wide frame only, which the owner hasn't seen (long posting is off, so they block nothing yet; ask
  before long videos post): a wide place with no subject circles 6 px so the camera never rests (ce946a1c); a vessel's
  near cells wrap round over a wider span (f72225a6); the cells that cover a held change take 1.8 s (8c109912); a gliding
  ring starts nearer and settles later (dd35192c); in a door change, what stands nearer than the door shows only while
  the camera is slow (5b40a34e). The look changes that Shorts show too (flat bands in the hills, lab bench and lab
  track; the calendar page's slow turn; the vessel's near cells less blurred; lamps, pins and receptors mixed unlocked;
  one soft limit for a subject's room) were put to the owner as before and after frames on 2026-12-16, not yet answered.
- A caption over a very bright shape in a long video once read as 3.0% soft glow at 267.20 s (the letters' halo and the
  caption's shade together; the shade alone the page draws measures 0). It is not exempted on the Shorts branch: the
  pixel-glow check is main's. It is to be handled on the long-video branch with a saved frame; a render the glow check
  refuses now keeps its first refused frame as `pixel-glow-frame-<n>.png` beside its report.
- Two faults of the AI usage controls are short races, not broken settings: "concurrent accounting updates" (several
  workflows wrote the day's ledger at once and every retry lost) and "date changed during reservation" (the UTC day turned
  while a call was being booked). Each stops the piece with reason "usage", which turns the run red, though the next run
  usually books the call. They stay faults on purpose: telling a race from a broken ledger needs more than the message,
  and a wrong "waiting" would hide a real fault.
- The advice scene's window, two shots since 2026-12-16: on the 6 accepted scripts of 2026-12-16 the calm words that fit
  ran 11 to 28, and 15 to 22 fitted all six, so the writer is asked for 16 to 18. A refusal gives that script's own
  window in one message.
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
  warning's last caption, and takes about 0.9 s more of the advice shot. When the kit then finds the advice line too
  briefly bright on a cut advice shot, more calm words change nothing, and the writer is told to put a calm scene
  between them. Putting both scenes in one world removes that change, but the pair then filled over 34% of the video
  with one world in both scripts tried, so the builder doesn't do it.
- A warning's cause must be fully bright before its first caption. When the voice leaves almost no pause before a
  warning scene, the kit refuses it. Since 2026-12-16 the fastest read before the voice has the pause before each warning or urgent
  scene at 0.36 s (`WARNING_PAUSE_LEAST`), the shortest of the 6 such pauses in 17 saved real narrations (0.36 to
  0.875 s; the estimate gives 0.47 s at the usual pace). On the 6 scripts of the 2026-12-16 writer batch it refused one,
  c02, the one script a stand-in voice then refused "cause-first" after the voice at a pace the gate accepts; the other 5
  were still accepted.

## Long videos (2026-12-16)

The same format, checks and builder, with the kind of video passed through (`limits.builder.long`). What differs:

- The wide frame's own numbers from the catalogue: a calm shot lasts 2.2 to 5.5 s, so one sentence is one shot, and a
  sentence starts a new shot unless nothing else is legal. Lines run 10 to 15 words. A line needs 2 pictures from 14 words.
- The advice scene is cut in two as in a Short (adviceSplit), with the calm shot at the wide frame's own look length
  (`adviceRest`: 2.05 to 6 s, the look part's shortest with `BEFORE_MARGIN`, and its longest).
- The writer lists every re-hook scene in `rehooks` (no `rehook_scene`). The kit takes one re-hook only, so the plan
  carries none: the word count between re-hooks is checked on the script.
- At least 9 worlds. A world comes back only after two other worlds, on the lines and again on the built shots, because
  the kit refuses a composition that returns with one place between, and no world takes more than a fifth of the stays.
- No shot with a subject pushes in (fast push, dolly in) except the first and the last, and the last scene's subject is
  one of 14 that fill the wide frame (measured with the kit on 2026-12-15: 61% to 63% of the short side; the other 20
  reach 49% to 59% and the kit's reward check refuses them).
- One calm scene stands between a warning scene and an urgent scene. Without it the kit's cause rule failed at a fast
  read by 3 frames while the usual and the slow pace passed.
- It uses `open`, `look`, `advice`, `warning` and `urgent-help` only. No chapter, source, medicine or correction
  shots: the kit doesn't require them, and they stay with the AI planner's old format.
- Three rules come from the render's pixel check, which the validator's frame checks can't see (2026-12-16): no hand-held
  move beside a shot in the same world (the sway starts and stops in one frame), no two shots in a row in one world when
  neither has a subject (the camera cuts inside the place), and no rack focus (see below).

### Proof and what is still open

- `scripts/flat-build-long-selftest.ts` (run by both selftests): the fixture, every pace, the long line rules, the
  refusals with their messages, random long scripts inside the bounds, and the producer with the builder on for a long
  video (no shot planner call, an old-format long keeps the planner, a refusal goes to the writer, a validator that
  never finished pauses the piece).
- The kit's real validator on every frame of the fixture's plan: no problems at 0.9, 1.0 and 1.1 (31,647 to 38,680
  frames, 26 to 31 s each).
- Saved long pieces: the one saved real long draft (2026-12-10, old format, 111 scenes) is refused before the voice with
  9 lines over the length limit and an advice scene of 3.59 s against the advice shot's 4.55 s. On main that script
  was voiced first and stopped at the planner. Two saved AI-planner long plans fail main's validator (104 plan
  problems, and 15 frame problems).
- Writer batch, 2026-12-16 (local, writer only, no fact check, nothing paid): 4 saved topics as long videos, 4 accepted
  in 9 writer calls (2, 3, 2, 2), 21 to 27 minutes a piece. A first call takes about 16 minutes and a fix about 5.
  The refusals were one world that came back too soon, one limit text 1 word too long for a fast read, one stretch of
  3.1 s with no change, words the voice can't say, and one action word with no shot acting it.
- **A full long render passes locally (2026-12-17, test mode, a stand-in sound, no Claude call, nothing paid).** The
  long fixture (589 s, 195 shots, built at the usual read) passed the validator on all 35,321 frames, then the render
  (1920x1080 at 60 fps, 0 problems, about 59 minutes on the CPU at 10.7 frames a second), the mix, the finish and the
  machine check (0 errors). The render gave four look warnings, which warn and never hold a video: `film-colours` (the
  whole video one colour with no accents), `pixel-pop` at 35.13 s, `pixel-pop` at 306.98 s, and `film-fresh` (the same
  compositions keep coming back: 18.4 where 45 is wanted). The machine check's one warning was that its scene-change
  count found no cut in the whole video, since the flat shots change softly. The earlier stops (a hand-held sway that
  jumps at a cut, a camera cut inside one place, rack focus over a bright page, soft halos in the lab) are builder rules
  or main's kit drawing now. Not yet tried: a real voice, the Claude checks and a run on GitHub.

### Merged onto main (2026-12-17)

- The builder for long videos now runs on main's rules too: the three reads from `paceBand`, the advice scene cut in two,
  the last shot's other camera moves (`endMoves`, never rack focus in a long video), the palette's left-out places, and
  the render's own plan repair (another render of a long video needs the render step's 200 minutes before the deadline).
- The fixture follows main's rules: no `drifting-cells`, a kitchen with a meal only on a line that says "meal", an
  advice scene with two calm sentences after the advice line, and a safety scene counts as a place between two calm lines.
- Two kit check changes from the old branch were not merged, because each would loosen a check: the film check's "fresh"
  measure only within 90 s (main reverted it on 2026-12-16), and the glow check leaving out a caption's shade over a bright
  shape.
- A long video in test mode pays for one voice run only (`pieceVoiceLimit`: US$1.50), the owner's limit for the long
  test. Every other piece keeps `VOICE_COST`'s piece limit.
- `scripts/flat-starts.ts` prints the Claude starts a piece needs, worked out from the checks' own code. For the
  fixture (589 s, 195 shots): medical 5, picture 10, anatomy 8, and 15 for the other steps, 38 in all on first tries.
  A fix round, retries and the topic step come on top.

### The long test run (runbook)

- The test-mode voice cap is per piece: one voice job (US$1.50) for a test long video. So a `kind=long` test is one
  dispatch for one new piece; any later dispatch only continues that piece. A second new long test piece needs the
  owner's OK.
- A test dispatch first continues any unfinished test piece of either kind, and starts nothing new while one is
  unfinished. Check the test store first: `npx tsx src/flat/cli.ts test-pieces` lists those pieces (date, id, kind,
  status, step), reading only. It needs the private store's keys.

**The public log never carries agent-written text (2026-12-17, review 17).** A follow-up stop printed an on-screen
label, a caption and the spoken words in the public Actions log. The one-line stop pointers ("[S1] skipped at ...",
"continues from the ... step") now print `publicReason`: a follow-up stop is cut to its issue id and kind
("followup: issue V1 is a blocker"), any other reason is cut at its first must-, should- or tiny-fix, or after "can't be
fixed" (the checker's own words follow it with no quotes; review 19), and quoted text is
dropped. The full reason stays in the piece's private state.
