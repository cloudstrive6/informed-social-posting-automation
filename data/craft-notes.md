_Based on 37 QA records from 2026-11-25 to 2026-12-08: 20 Shorts, 14 long videos and 3 carousels, all about GLP-1. Records from 11-18 to 11-24 have dropped out of the window. **1 record is new since the last pass:** C1 Hair Shedding (12-08, ready). It repeats known caption faults: an added "often", a dropped "may be helpful" hedge, pooled-data scope and the TikTok hedge left out, and Threads cutting a see-a-doctor reason._

_**Production pause (owner, 2026-12-01).** Nothing has been rendered since 11-30. The flat vector explainer format is paused. Never publish, re-render or replace the 11-30 items (Myths L1, S1, S2, S3). The Motion Designer rules below come from faults in the paused format. Apply the same rules to whatever format the owner approves. The backdrop rules apply only if old assets are reused._

_**11 held or failed in this window:** 8 for audio or narration (masking or misread drug names: L1 11-25, L1 and S1 11-26, and L1, S3, L2, L3 and L4 on 11-29), 2 for sources or fact-check (L2 and L3 11-26), and 1 for packaging (L3 11-25; L4 11-29 was also held partly because packaging never ran). Beat timing is checked only by the automatic beat-sync gate. Earlier offset-beat findings were a QA bug and have been removed. Ignore any finding that cites a 90 s or 170-word Shorts limit._

_**Shorts closing (owner OK 2026-11-12; applies to content dated 2026-11-17 on, including re-renders of older scripts):** no subscribe line or card, no Exp F card, no "link in the description" line or card, and no promise of a full video. Never add any of them back._

### Motion Designer
- **Masking is a ship-blocker. Measure it last, on the final file, after every re-render.** Never mark a piece "ready" above 0.02, and aim for 0.015 or lower. Default to the quiet bed (every 11-30 piece measured 0.012 or less), and duck the music under all narration. Never put a stinger on a number, a drug name or a safety line. Above 0.04, rebuild the mix from scratch. (9 pieces were over 0.02: 6 were held and 3 went out "ready", e.g. S2 11-29 at 0.051 and S1 11-29 at 0.038. S1 11-28 shipped at exactly 0.02.)
- **Run speech-to-text on every scene before handoff.** Check drug names first, especially two names side by side. Then check decimals and hazard ratios, then "label's", "vs" and contractions. Regenerate any misheard scene with a phonetic respelling, re-time it and recheck it. (Misread drug names in 5 long videos, 4 of them held: "tears appetite" twice, "moongiaro", "found ao", "semi un drill tide", "entire zep a tite mone jro". 0.80 was heard as "eighty". "vs" and "label's" caused subtitle mismatches in 2 Shorts.)
- **Check the render against its own scene ID, not against the plan.** Tick off every element on the shot list, because a missing element is a fault. Confirm that no shot pulls in another scene's art, caption or tag. (Missing elements in 11 pieces, e.g. L1 11-30, which lacked the scales, pot, calendar, biceps and second package. Wrong-scene content in 5 pieces, including L1 11-28, L2 11-29, L3 11-29 and S4 11-29.)
- **Build captions and tags from `on_screen_text`, never from the narration. Numbers are digits that match the stat pill.** Before render, search for POINT, PERCENT, ONE, TWO, NINE, TWENTY, SEVENTY, "TYPE TWO", brackets and the raw tag "Label". Replace "Label" with the document's real name. (Spelled-out numbers in 8 Shorts, most recently S3 11-30. Raw "Label" in S3 11-29.)
- **The closing safety cards are fixed and pre-split. Never run them through the auto-splitter.** "NOT PERSONAL ADVICE, SO ASK YOUR PRESCRIBER." is one card. The don't-stop line is exactly two cards: "FOR ANYTHING THAT ISN'T ONE OF THOSE EMERGENCY SIGNS" / "DON'T STOP OR CHANGE YOUR MEDICINE ON YOUR OWN." Use "THAT EMERGENCY SIGN" only when exactly one sign was named. Each emergency sign keeps the guide's full wording ("stomach area (abdomen)", "with or without vomiting", "healthcare provider", "right away") and ends on a period. Read the last 4 cards of every Short before handoff. (Safety cards were split or broken in 7 Shorts. The emergency wording was shortened on screen in 7 pieces, including long-form L1 11-25 s26 and L4 11-26 s65.)
- **Every other caption card is one whole clause on 2 lines or fewer.** Never end a card on a comma, dash, colon, bare number, possessive or THE, A, CAN, WHEN, YOUR, THOSE, POINT or DON'T. Never split a compound ("BLOOD / PRESSURE"). Compare each card with its script line word for word: S2 11-30 rendered "YOU DID WRONG.", which reverses the meaning. (Found in 19 of 20 Shorts.)
- **Tags:** clear the previous card, tags and bubbles, including ghosted ones, before each cut. A tag never repeats the caption word under it. In Shorts, show at most 2 tags, keep them above y 1150 and never put them behind the caption pill. In long-form, the bottom of every tag sits at y 1000 or less. Labels are 40px or larger and never truncated. No empty bubbles and no dash-placeholder rails. (41 Shorts overlap findings, 9 of them in S1 11-30 alone, and 4 tags repeating the caption word. Long-form had about 146 off-screen and 75 tiny-text findings. 5 truncated labels: "Tirzepa", "Pro", "…naglutide", "…ation Guid", "g weight loss".)
- **People are whole characters with a face, neck and shoulders, and are never cropped by the counter, a tile strip or the frame edge.** Draw every person the shot list names as a person, never a donut, blob, torus, mannequin or ghost outline. Never put a mascot on a face. Lock each character's skin tone, hair and outfit across shots. In long-form, every shot has a labelled hero covering about 25% of the frame or more. (Floating heads in 23 of 31 rendered pieces. A shape in place of a named person in 11 pieces, latest S1 and S2 11-30. 77 near-empty findings in long-form. A skin-tone change in L1 11-29.)
- **Shorts frame 0.0 s shows the named hook character in full, with the hook's key elements already on screen. The picture changes by 2.5 s.** (8 Shorts failed this: S3 11-30 opened on a blood cell and held 2.7 s, S2 11-25 held 2.8 s, S4 11-26's elements arrived at 1.1 s, and S1 11-27's hero was hidden under a blanket.)
- **If old assets are reused:** no teal or green cabinet strips, no hanging ornament circles, and no starfield, bokeh or rising bubbles. Night beats get a dark night room, never the daytime striped room with a moon icon. (Cabinet strips or ornaments in 13 pieces, starfields in 10, daytime rooms on night beats in 5.)

### Scriptwriters
- **Shorts length and closing:** 55–70 s and 135–160 spoken words, never more than 160. Count the words by hand and log the exact count (logged wrong 3 times). Scene 1 carries the spoken hook. Close in this order: "Not personal advice, so ask your prescriber.", then the emergency and don't-stop lines when needed, then the loop line (order wrong in S2 11-28). No standalone validation line. Never promise a matching full video in a Short (S2 11-25, S3 11-28).
- **Write narration exactly as it will be spoken:** no digits or abbreviations ("versus", "type two"), and decimals read digit by digit. Spell out contractions outside the fixed lines (6 pieces, latest L1 11-30 s62). Write "the label says", never "label's". Write "tirzepatide, sold as Mounjaro". Put a phonetic respelling for every drug name in the TTS field. Stay evergreen: no "now", "new" or "the only" (L1 11-26, L1 11-27).
- **Copy the fixed safety lines exactly** (about 10 findings, latest S3 11-30):
  - Use the drug's own guide verb ("Stop using WEGOVY…" / "Stop taking FOUNDAYO…").
  - List the allergy and gallbladder signs in the guide's order.
  - Low blood sugar: "such as a sulfonylurea or insulin", in that order, and also "reported without type 2 diabetes".
  - The fluid caveat ("unless you have been told to limit fluids") is our own. Never attach it to the guide, the NHS or a quote.
  - A two-drug comparison lists the shared MTC/MEN 2 boxed warning.
- **Keep each finding at its source's exact number, scope, verb and hedge, on every card and in every recap** (about 40 findings, including the L2 11-26 fail):
  - Never add "even", "often", "big", "most" or "many".
  - Keep "may", "median", "on average", "postmarketing reports" and "placebo plus counseling".
  - Never upgrade a non-inferiority result ("tougher test").
  - Never tie a whole-trial rate to a named character.
  - Tag a source only for the sentence it supports. Our own tips get no tag.
- **Run the muted-viewer test, starting with the opening card.** The opening card names the exact drug and shows sentence 1's answer with its hedge. Every stat card names the measure, the drug and dose, both groups, the full population and the timeframe. The caption shows the number the narrator is talking about (L4 11-29 s34). List cards show every spoken item (L4 11-29 s4). Put both don't-stop cards in `on_screen_text`. (17 pieces.)

### Carousel Designer
- **Make a carousel only when the scheduler asks, and reuse verified Short text only.** Quotes match the source character for character. Every stat slide carries the population and the timeframe. Keep the source's hedge ("may be helpful") and never add "often". Include the guide's own action line and the source's reason to see a doctor. No engagement-bait bubbles. Never list our own tips under "the label says". Cite the date printed on the linked document. (All 3 carousels had findings: C1 11-27, C1 12-01 and C1 12-08.)

### Social Copywriter & packaging
- **Run packaging on every piece before handoff** (L3 11-25 hold; L4 11-29 held partly because packaging never ran).
  - Titles and first lines use only what the script says: S1 11-30 added "stairs", and S2 11-25's "Slowed at 72 Weeks" was wrong.
  - Never make a holiday or meal look like the cause (S3 11-26 title, S3 11-27 "dinner").
  - Thumbnail numbers show the drug and the comparator separately ("44–62% VS 10% PLACEBO"). Never use a merged range or a bare number (L3 11-29 "8.0%"). The subtext keeps the full population and says when a use isn't approved.
- **Long-form descriptions:** 1,250 characters or fewer, with line 1 empty. A Medication Guide quote gets the guide's own URL. End exactly on "…whether it's right for you." with no placeholder and no trailing newline. (L1 11-27 was over at about 1,295 characters, L1 11-30 had a trailing newline, and 3 pieces were missing the guide URL.)
- **Name one real watch-next target in the post notes of every long video and Short,** from the playbook's link list, matching the drug and population. Never use a placeholder, the home page or MQqAwUKAKSI. (Missing or a placeholder in 4 long videos: L4 11-25, L2 11-26, L1 11-29 and L1 11-30.)
- **Every caption ends exactly on "Not personal advice. Talk to your doctor or prescriber about whether it's right for you."** Hashtags and the don't-stop line go before it. Every scripted safety line (emergency, don't-stop, birth control, insulin or BP medicines, when to call) goes on every platform with room, including the YouTube Short description and TikTok. Never turn a safety line into a question, and never shorten the don't-stop line to "for anything else". (Safety lines were missing on a platform in 6 pieces, latest C1 12-08 Threads.) On Threads (about 300 characters), cut facts down to one line and never cut a safety line (about 10 over the limit).
- **Copy facts, populations, hedges and attributions word for word, on every platform.** Keep "researchers think" and "the Medication Guide says". Keep pooled-data scope ("Study 1 no type 2 diabetes plus Study 2") and hedges such as "not a prediction" on TikTok too. Add no openers, questions or engagement prompts. The only hashtags allowed are generic drug names: no brand names, #shorts or symptom tags. (Added openers or questions in 9 pieces. Scope or hedge dropped on a platform in about 8. Banned hashtags in 3.)

### Everyone
- **Render nothing in the paused format.** Never publish or re-render the 11-30 items, and never repost a live Short. Live videos (ssb7Zcs3KSY, SURPASS-2, Months 2–6, LH-HTtwKz5I, pC3XshJTcis) get edits to the title, description or pinned comment only. If the owner approves reusing fact-checked scripts, never rewrite them, but fix these first:
  - Serious Risks: regenerate the "tears appetite" and "moongiaro" scenes. Drop "now" in s4, s56 and s61. s25 says "postmarketing reports". Cite the Medication Guide.
  - Fatty Liver: thumbnail "MASH RESOLVED: 44–62% VS 10% PLACEBO", subtext "ONE PHASE 2 BIOPSY TRIAL · NOT AN APPROVED USE".
  - Mounjaro vs Trulicity (SURPASS-CVOT): s9 says non-inferior against an active drug. Name a watch-next target.
  - Wegovy Pill: respell semaglutide and remix to 0.02 or lower. s5: OASIS 4 is 64 weeks of treatment, 71 in total. s25: up to 4 oz of plain water. s50: "Stop using WEGOVY…". s51: also reported without type 2 diabetes. Keep "with or without nausea or vomiting". Watch-next = ssb7Zcs3KSY.
- **Every source has its own working URL and the date printed on that document, in its own words.** Never use a placeholder, a staff note, a bare year or another drug's date (L3 11-26 failed with Zepbound's date on Mounjaro; S2 11-26 had a placeholder date; staff notes appeared in S1 11-28 and L4 11-29; about 10 findings in total). Known dates:
  - Mounjaro PI and Medication Guide: "Revised: 8/2026".
  - Zepbound: "Revised: 11/2026".
  - Ozempic: "Revised: 5/2026".
  - Wegovy guide: "Revised: 6/2026".
  - Foundayo Medication Guide: "Issued: 07/2026".
- **Give every result its exact scope:**
  - Obesity trials: adults with obesity, or with overweight plus a weight-related condition. Prediabetes alone is not an approved use.
  - Pooled label data: Study 1 (no type 2 diabetes) plus Study 2 (type 2 diabetes only), "for up to 72 weeks".
  - SURMOUNT-1's comparator is placebo plus counseling.
  - SURMOUNT-4: +14.0% regain on placebo, still 9.9% below baseline on average. The 3:1 fat-to-lean split comes from the 160-person substudy.
  - SELECT: adults 45+ with established CV disease and BMI 27+, without diabetes. About 40 months is the average follow-up.
  - SURPASS-CVOT: 12.2% vs 13.1%, HR 0.92, non-inferior, no placebo group.
  - OASIS 4: 64 weeks of treatment, 71 weeks in total.
  - Foundayo: 10.3% vs 2.7% stopped because of adverse events.

_Updated 2026-12-08 from 37 QA records (all GLP-1, 11-25 to 12-08)._

_Updated 2026-12-08 from 37 QA records._
