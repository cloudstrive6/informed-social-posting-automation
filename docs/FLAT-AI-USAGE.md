# Flat space: where the Claude starts went (2026-12-12 to 2026-12-14)

Measured on 2026-12-15 from the `[AI usage]` lines and the `agent <name>: starting` lines of every Flat space videos,
Daily production, Trend radar, Growth review and Analytics run created from 2026-12-12 00:00 UTC to 2026-12-14 23:59 UTC
(41 runs). One `[AI usage]` line is one start of the daily 75.

## Flat space videos: 145 starts, 0 videos queued

| Step | Starts | Notes |
|---|---:|---|
| Topic (`flat-topic`) | 21 | 2 to 4 a plan run |
| Topic check (`flat-topic-check`) | 14 | |
| Script writer (`flat-writer`) | 33 | first draft plus rewrites |
| Fact check (`flat-fact-check`) | 38 | each round is a check plus, often, one record fix |
| Shot planner (`flat-shots`) | 38 | 36 of them in pieces skipped at shots |
| Post text (`flat-post`) | 1 | |
| **Total** | **145** | |

13 pieces were made (one was paused at the daily cap and finished in a later run). Where they stopped, with the Claude
starts each one used in its make jobs (topic starts not included):

| Outcome | Pieces | Starts | Detail |
|---|---:|---:|---|
| Skipped at shots, "after 3 fixes" | 9 | 84 | 4 part lengths (advice 2.5 s and 3.9 s against 4.1 s, advice 6.8 s against 6.5 s, look 1.1 s against 1.2 s), 1 pace (2.12 s), 2 a title that leaves out its condition, 1 loop plus a limit's reading time, 1 foreshadow limits |
| Skipped at script, fact check REVISE | 1 | 11 | 5 writer and 6 fact check starts |
| Skipped at voice, exit 6 (the finished narration failed) | 2 | 8 | Gemini, not Claude; the approved scripts were thrown away |
| Skipped at render, exit 1 | 1 | 7 | |
| Queued | 0 | 0 | |

Every skip threw away its approved script and fact check (2 to 8 starts) and its paid voice, and the slot's next attempt
spent 2 to 4 more starts on a new topic. Each shot skip used all 4 shot starts, and 5 of the 9 final problems were plain
numbers (a part's length or the pace) that code can work out.

## Other workflows

| Workflow | Starts | What happened |
|---|---:|---|
| Daily production | 9 (3 a day) | GitHub ran the 02:00, 02:30 and 03:00 UTC crons 14 to 16 hours late. Each start ran the radar's scout before the duplicate guard, then skipped, or found nothing to make (flat vector is paused, carousels only on Tue and Fri). |
| Trend radar | 4 | 3 hit a confirmed Claude limit (each used a start); the 2026-12-14 20:56 run was refused by the daily cap before any start. |
| Analytics & learnings | 3 | 2 hit a confirmed limit. |
| Growth review | 0 | 2026-12-14 09:32: refused by the daily cap before any start. |

No loop: none of these retried within a run. The limit failures are what the cooldown (40270b18 and 984cab78) now stops,
and the radar's daily reuse and the "nothing new" skips are live since 40270b18. The voice step (Gemini) never calls Claude.

## What changed on 2026-12-15

- The shot planner gets the checks' own numbers up front (`rules_the_checks_use`: each part's shortest and longest time,
  pace, reading time, advice time, new-limits time, copied text, foreshadow, and every scene's and sentence's times),
  built from the same constants and functions the checks use.
- Code repairs more without Claude: a part a word too short or too long is lengthened or shortened from either end, or
  folded into the shot before in its own scene; text the kit can't give its reading time, or that drops its condition,
  is left out. Code never drops or empties the hook, a care scene, or an advice, warning, urgent-help, medicine,
  correction, source or question shot. Each change is kept only when the checks then find fewer
  problems.
- A fix round names the shots to change, and code puts every other shot back as it was (a foreshadow, a part used twice or
  a run of one part frees every shot, since the fix can be in a later one). A round that leaves exactly the same problems
  (measured numbers aside; shot ids and word places count) stops the piece before another start.
- A slot's next attempt starts from the skipped attempt's approved script, fact check and voice when it stopped at shots,
  or render. Never after a voice failure, since those mostly depend on the words. A script is reused once, and the
  give-up rule still ends a slot.
- The paid voice has two limits. Per piece (`VOICE_COST`): a Short's run is capped at $0.25 and the piece at $0.50; a long
  video's at $1.50 and $3.00, kept by piece id (`voiceFolder`). Per posting slot (date and slot, the first piece and every
  replacement together): at most `VOICE_SLOT_PIECES` = 2 piece limits, so the hard bound is $1.00 for a Short slot and
  $6.00 for a long one, however many attempts the slot has. It is counted from the same durable cost records (every run
  at its full cap), so a crash or a second run that day can't reset it. When the next paid run could pass it, the slot
  stops for the day: a replacement that would need a new voice is refused before its topic or writer call (in the plan
  step, or at the start of the script step), the planner gives that slot no more replacements, and the finish report
  says so once, as the limit working, not a fault. A replacement that carries the skipped attempt's voice (a skip at
  shots, render or post) pays nothing and still runs. A piece that can't pay for another voice run stops at the final gate
  rather than rewriting its script (2026-12-16). Steps without the private store's keys (the plan step, the final checks)
  read a copy of the day's records that plan-pull and pull make.
- A post text that runs out of tries keeps everything made before it too (script, fact check, voice, shots, and the
  render, mix and finished video when a fix round reran the post after them): only a fresh post text is written, so a
  post refusal never costs a paid voice (2026-12-16).
- Advice to change a medicine or a dose: the gate is one more field in calls that already run, never an extra call. The
  fact check answers `medicine_actions` (does any sentence in the script, title or hook tell or invite the viewer to
  start, stop, skip, delay, change or resize a medicine or a dose, even as a question, a permission, a tip or a report of
  what others say?), and every listed sentence goes back to the writer by name before the voice; the trust check answers
  the same question for the post texts, titles, cover, tags and spoken words after the render. A missing or broken answer
  fails closed. The regex `actProblems` in words.ts is only a cheap first pass, not a safety gate: on 47 fresh sentences
  a reviewer wrote it refused 6 (2026-12-16).
- The give-up rule counts only skips made on the code that runs now (`flatCodeHash`): the flat-space code, prompts and
  voice files, and since 2026-12-16 the privately fetched scoring kit by the hash the run pins (`FLAT_KIT_SHA256`), so a
  new kit reopens a slot as a code fix does. The plan job's topic step and the make job both get that variable, so the
  hash a skip records and the hash the plan compares it with are worked out the same way.
- Daily production runs its duplicate guard before the radar.

Approved by the owner on 2026-12-15 and added the same day:

- After the voice's finished narration fails (exit 6), the slot's next attempt keeps the approved topic and topic check
  and writes a fresh script: no topic starts. Only the same slot's own attempt (same date, kind and mode, inside the slot's
  window), and only once. After a script or fact check skip it still picks a new topic.
- Script and fact check rounds stop when a rewrite leaves exactly the same open findings (the same lines flagged at the
  same severity, and the same problems, measured numbers and percentages aside). The piece is skipped exactly as when the
  rounds run out; a round that changed or cleared any finding goes on.
- The kit renderer: on a Short whose last scene has other limits than its first, the loop brings back the first frame's
  own limits (same box, words and name), fully up by the last frame, and they need no reading time of their own, since they
  were read at the start. The pixels already matched; the records gave the returning limits a new name, which failed
  "limit-9 doesn't match the first frame" and a reading-time check. On the test piece the frames are pixel-identical
  before and after.

## Expected starts per queued Short

Before: 145 starts for 0 queued. A piece that passed would have used about 2 topic, 5 to 6 script and fact check, 1 to 4
shot and 1 post start: 9 to 13.

After: about 2 topic (0 when a script or topic is reused), 2 to 6 script and fact check, 1 to 2 shot and 1 post start: 9 to 11
for a first attempt that passes, and about 2 to 3 shot starts plus 1 post start for an attempt that starts from a reused
script. A failed shot plan now costs at most 2 to 3 starts instead of 4 plus the thrown-away script.

After voice exit 6 (2 pieces, 8 starts) the next attempt still writes a new script, as the state keeps only the exit
code, not whether the words were at fault, but it keeps the topic. A fact check that repeats the same findings now costs 2
writer and 2 fact check starts instead of 5 and 5 (the S11 skip on 2026-12-15 used 11).

## 2026-12-15, later: Shorts are planned by code

The shot planner step was the largest single stop (38 starts, 36 of them in pieces skipped at it). A Short's shots are now
built by code from the writer's builder format and the voice's word times (docs/FLAT-BUILDER.md), so that step uses no
Claude start, and a script no legal plan can hold is refused inside the writer's own tries, before the voice is paid for.

Expected starts per queued Short, counted as above (the final checks and the scoring are unchanged and aren't in this
count): about 2 topic (0 when a topic is reused), 1 to 3 writer and 1 to 2 fact check starts for a script that passes its
first round, 0 shot and 1 post start: 5 to 8, against 9 to 13 before. Each of the writer's fixes is its own start, as
before: a refusal by the builder or the kit goes back to the writer within its 2 fixes, as its other code checks do, so
the new format moves starts from the shot planner (1 to 4 a piece, after the paid voice) to the writer (0 to 2 more a
piece, before it). In a local batch of 5 real topics on 2026-12-15 (16 writer starts, no fact check, nothing paid), 2
first drafts passed every code check, after 1 and 3 starts, and 3 were refused after 3, 3 and 6: one by the kit's
first-frame rule (a 6-word hook text beside an organ), one where a builder fault refused a good second draft (fixed, with
a test), and one where a rewording for the voice was refused. That last one was not fixed by keeping the other scenes,
as this page first said: the rewording check compared the lines and the audit whole, so no rewording in the builder
format could pass. It is fixed now, with a test that runs the voice's rewording through the producer. The earlier replay
of that piece left the rewording check out, so its "would pass" was wrong; the second piece's replay stands.

A second batch that day, 12 saved topics, writer only: 11 accepted in 25 writer starts (1.7 for each accepted script, 4
on the first start). Three topics lost a start to "insulin", which the voice refuses like any unapproved medicine name;
the writer's prompt now says so. The kit's check before the voice then ran at the usual pace only, and 4 of the 11 had
no legal plan at a fast read. It now runs at a fast and a slow read too. A third batch of 5 topics with that check: 3
accepted in 12 starts (2.0 for each accepted script). So expect about 2 writer starts for a first script, not 1.

When the builder still can't make a legal plan from the real word times, the piece stops at `shots: builder: ...` and the
slot's next attempt keeps the topic and writes a fresh script (the same script and voice would build the same plan). When
only the music refuses every peak of a builder Short, the topic is kept too and the script is written afresh (the same
script and voice would be refused at the same places). The AI planner stays for long videos and for a Short whose
approved script was saved before the builder format. A builder Short never calls it: a fault the final checks find in
its shots goes to the builder's next plan.

## 2026-12-16: long videos are planned by code too

A long video's shots are built by code from the same builder format (docs/FLAT-BUILDER.md, "Long videos"), so its shot
step uses no Claude start. Before, a long plan took 1 start for each of its parts and each retry. In a local batch of 4
long topics (writer only), 4 scripts were accepted in 9 writer starts. Expect 2 to 3 writer starts for a long script
before the fact check, each first draft about 16 minutes. The long quota stays at 0 until a full long render passes: the
kit's own render check still refuses long plans at 60 fps (see that page).
