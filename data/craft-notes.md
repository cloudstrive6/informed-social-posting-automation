_**Too few records to see new video patterns.** This window has 3 QA records, all carousels: C1 Heartburn at Night (12-15, ready), C1 Still Full the Morning After (12-18, ready) and C1 Bloated or Gassy After a Big Holiday Dinner (12-22, **held** by the Editor-in-Chief). No Short or long video has been rendered since 11-30. The video rules below come from the 37 records of 11-25 to 12-08. They stay because no new render shows those problems are fixed. When rendering restarts, the first new records will show which ones still apply._

_**Production pause (owner, 2026-12-01).** The flat vector explainer format is paused. Never publish, re-render or replace the 11-30 items (Myths L1, S1, S2, S3). Apply the Motion Designer rules to whatever format the owner approves._

_**Holds:** 1 in this window. C1 12-22 was held because slide 6 misquoted the Zepbound Medication Guide's pancreatitis sign by dropping "nausea", which contradicted the correctly quoted captions. It also had a literal `""` placeholder in youtube_short_title. In the older window, 11 items were held: 8 for audio or narration (masking or misread drug names), 2 for sources or fact-check and 1 for packaging. L4 11-29 was also held partly because packaging never ran. Only the automatic beat-sync gate checks beat timing. The old offset-beat findings were a QA bug and stay removed. Ignore any finding that cites a 90 s or 170-word Shorts limit._

_**Shorts closing (owner OK 2026-11-12; applies to content dated 2026-11-17 on, including re-renders of older scripts):** no subscribe line or card, no Exp F card, no "link in the description" line or card, and no promise of a full video. Never add any of them back._

### Motion Designer
- **Masking blocks shipping.** Measure it last, on the final file, after every re-render.
  - Never mark a piece "ready" above 0.02. Aim for 0.015 or lower.
  - Use the quiet bed by default and duck the music under all narration. Never put a stinger on a number, a drug name or a safety line.
  - Above 0.04, rebuild the mix from scratch.
  - Evidence: 9 pieces were over 0.02. 6 were held and 3 still went out "ready", e.g. S2 11-29 at 0.051.
- **Run speech-to-text on every scene before handoff.** Check in this order:
  1. Drug names, especially two names side by side. New names such as Glemway and cagrilintide need a phonetic respelling from the start.
  2. Decimals and hazard ratios.
  3. "label's", "vs" and contractions.

  Regenerate any misheard scene with a phonetic respelling, then re-time it and check it again. Evidence: misread drug names in 5 long videos, 4 of them held ("tears appetite", "moongiaro", "found ao"). 0.80 was heard as "eighty".
- **Check each render against its own scene ID and shot list.**
  - Tick off every listed element. Missing elements were found in 11 pieces.
  - Use no art, caption or tag from another scene. This was found in 5 pieces.
  - Build captions and tags from `on_screen_text`, with numbers as digits that match the stat pill.
  - Before rendering, search for spelled-out numbers (POINT, PERCENT, TWO, TYPE TWO), brackets and the raw tag "Label". Spelled-out numbers appeared in 8 Shorts.
- **The closing safety cards are fixed and pre-split. Never run them through the auto-splitter.**
  - "NOT PERSONAL ADVICE, SO ASK YOUR PRESCRIBER." is one card.
  - The don't-stop line is exactly two cards: "FOR ANYTHING THAT ISN'T ONE OF THOSE EMERGENCY SIGNS" / "DON'T STOP OR CHANGE YOUR MEDICINE ON YOUR OWN."
  - Emergency signs keep the guide's full wording ("stomach area (abdomen)", "right away", "with or without nausea or vomiting") and end on a period.
  - Read the last 4 cards of every Short before handoff.
  - Evidence: 7 Shorts had split or broken safety cards, and 7 pieces shortened the emergency wording.
- **Every other caption card is one whole clause on 2 lines or fewer.**
  - Never end a card on a comma, a bare number, a possessive, or THE, A, CAN, WHEN, YOUR or DON'T.
  - Never split a compound ("BLOOD / PRESSURE").
  - Compare every card with its script line word for word. S2 11-30 rendered "YOU DID WRONG.", which reverses the meaning.
  - Evidence: found in 19 of 20 Shorts.
- **Tags:**
  - Clear the previous card, tags and ghosted bubbles before each cut.
  - A tag never repeats the caption word under it.
  - Shorts: at most 2 tags, kept above y 1150.
  - Long-form: the bottom of every tag sits at y 1000 or less.
  - Labels are 40px or larger and never truncated.
  - Evidence: 41 overlap findings in Shorts. In long-form, about 146 off-screen and 75 tiny-text findings.
- **People are whole characters with a face, neck and shoulders. Never crop them, and never draw them as a blob, donut or mannequin.**
  - Lock each character's skin tone, hair and outfit across shots.
  - Long-form: every shot has a labelled hero covering about 25% of the frame or more.
  - Shorts: frame 0.0 s shows the hook character in full with the hook's key elements, and the picture changes by 2.5 s.
  - Evidence: floating heads in 23 of 31 pieces, a shape in place of a named person in 11, and 8 Shorts failing the first-frame rule.
- **If you reuse old assets:** no cabinet strips, ornament circles, starfield, bokeh or bubbles. Night beats get a dark night room, never the daytime room with a moon icon. (Cabinet strips or ornaments in 13 pieces, starfields in 10.)

### Scriptwriters
- **Shorts:**
  - Use the length the playbook or task sets (currently 55–70 s and 135–160 spoken words, never more than 160). Count the words by hand and log the exact count. The count was logged wrong 3 times.
  - Close in this order: "Not personal advice, so ask your prescriber.", then the emergency and don't-stop lines when needed, then the loop line.
  - No standalone validation line, and never promise a full video.
- **Write narration exactly as it will be spoken:**
  - No digits or abbreviations: write "versus" and "type two", and read decimals digit by digit.
  - Spell out contractions outside the fixed lines (6 pieces).
  - Write "the label says", never "label's".
  - Put a phonetic respelling for every drug name in the TTS field.
  - No "now", "new" or "the only".
- **Copy the fixed safety lines exactly** (about 10 findings):
  - Use the drug's own guide verb ("Stop using WEGOVY…" / "Stop taking FOUNDAYO…").
  - List the allergy and gallbladder signs in the guide's order.
  - Low blood sugar: "such as a sulfonylurea or insulin", and also "reported without type 2 diabetes".
  - The fluid caveat is our own. Never attribute it to a source.
  - A two-drug comparison lists the shared MTC/MEN 2 warning.
- **Keep each finding at its source's exact number, scope, verb and hedge everywhere it appears: body, list items, cards and captions.** Evidence: about 40 findings plus the L2 11-26 fail. More recently, 12-08 added "often", 12-18 put a "so…" conclusion after "the label says", and in 12-22 the list items dropped "may" while the body kept it.
  - Never add "even", "often", "big", "most" or "many".
  - Keep "may", "median", "on average" and "postmarketing reports". If the body has a hedge, every list item that repeats the claim needs it too.
  - Never upgrade a non-inferiority result.
  - Tag a source only for the sentence it supports. Put our own conclusion in a separate sentence with no attribution ("That's why we suggest…"), never as a "so…" that follows "the label says".
- **Run the muted-viewer test, starting with the opening card** (17 pieces):
  - The opening card names the drug and shows sentence 1's answer with its hedge.
  - Every stat card shows the measure, the drug and dose, both groups, the population and the timeframe.
  - List cards show every spoken item.
  - Both don't-stop cards go in `on_screen_text`.

### Carousel Designer
- **Quote Medication Guide warning signs character for character. Paste them from the live DailyMed guide, never from memory or an earlier slide. This caused the 12-22 hold.**
  - Pancreatitis: "with or without nausea or vomiting" and "Sometimes you may feel the pain from your abdomen to your back." Slide 6 on 12-22 dropped "nausea".
  - Before handoff, diff every slide quote against the same quote in each caption. They must be identical, so the slide and captions can't disagree as they did on 12-22.
- **Make a carousel only when the scheduler asks, and reuse verified Short text only.** All 6 carousels so far had findings (11-27, 12-01, 12-08, 12-15, 12-18 and 12-22).
  - Cite the date printed on the document.
  - Never narrow a source. The 12-08 carousel turned "balanced diet incl. iron and protein" into a protein-only headline.
  - Headlines must read at a glance. The 12-18 slide-1 headline was flagged as awkward.
- **Paraphrase a source's reason in full, never half** (2 carousels):
  - Keep the reason to see a doctor, e.g. BAD's "to rule out other causes of hair loss".
  - Keep the NHS reason, e.g. extra pillows "make your symptoms worse".
- **Make every warning sign unambiguous** (3 carousels: 12-15, 12-18 and 12-22):
  - Name the condition the sign belongs to, e.g. "One of the guide's pancreatitis warning signs: severe stomach-area pain…".
  - If you list only one sign, call it "one of the warning signs", so the fixed don't-stop line ("those emergency signs") still fits. The fixed line itself never changes.
  - If a quoted sign is ambiguous for people on a weight-loss medicine ("losing weight for no reason"), keep the quote and add a clarifier outside it, such as "more than you'd expect".
  - Show side effects with the same rate as separate rows. Never group them under one figure (12-22 Threads).

### Social Copywriter & packaging
- **Every field is real or truly empty. A literal `""` is a placeholder and blocks shipping.** It appeared in youtube_short_title on 12-15 and again on 12-22, and contributed to the 12-22 hold. A carousel has no YouTube Short, so leave that field empty.
  - Never use a placeholder, the home page or MQqAwUKAKSI.
  - Name one real watch-next target from the playbook list in the post notes of every long video and Short. It was missing or a placeholder in 4 long videos.
- **Run packaging on every piece before handoff.** Skipping it caused the L3 11-25 hold and was part of the L4 11-29 hold.
  - Titles and first lines use only what the script or slides say.
  - Never make a holiday or meal look like the cause. A title like "…after a big holiday dinner" needs slides that discuss that moment, or a title framed as the moment, not the cause (12-22, plus earlier findings).
  - Thumbnails show the drug and the comparator separately ("44–62% VS 10% PLACEBO"), never a bare number. The subtext keeps the population and says when a use isn't approved.
- **Long-form descriptions:**
  - 1,250 characters or fewer, with line 1 empty.
  - A Medication Guide quote gets the guide's own URL.
  - End exactly on "…whether it's right for you." with no trailing newline.
  - Evidence: 1 piece over the limit, 1 with a trailing newline, 3 missing the guide URL.
- **Every caption ends exactly on "Not personal advice. Talk to your doctor or prescriber about whether it's right for you."**
  - Hashtags and the don't-stop line go before it.
  - Every scripted safety line, pharmacist line and see-a-doctor or see-your-prescriber reason goes on every platform with room, including TikTok and the YouTube Short description.
  - Evidence: safety content was missing on a platform in 8 pieces. C1 12-15 TikTok dropped the pharmacist line and 2 NHS reasons to see a GP. C1 12-18 Threads dropped "see your prescriber if fullness keeps…".
- **Threads (about 300 characters): open with the slide's hook word for word, then cut facts to one line. Never cut a safety line, a warning-sign lead-in or an attribution.** Found in all 3 carousels this window.
  - Keep "the Zepbound label says" (12-15).
  - Keep lead-ins such as "One of the… warning signs", so a single sign doesn't read as the only one (12-18).
  - Copy emergency wording exactly: "Call 999 or go to A&E (or your local emergency number)". Don't add a comma that makes it read as if you must do both (12-15).
- **Copy facts, populations, hedges, attributions and slide wording word for word on every platform, TikTok and Facebook included.**
  - Keep pooled-data scope ("Study 1 no type 2 diabetes plus Study 2"), comparisons ("than men") and hedges such as "not a prediction".
  - Don't reword slide headlines or list items. The 12-18 Facebook caption added "next-day".
  - No added openers, questions or engagement prompts.
  - Hashtags are generic drug names only.
  - Evidence: openers in 9 pieces, scope or hedge dropped in about 10, and slide wording paraphrased in C1 12-18.

### Everyone
- **Render nothing in the paused format, and never repost a live Short.** Live videos get title, description or pinned-comment edits only. If the owner approves reusing fact-checked scripts, never rewrite them, but fix these first:
  - Serious Risks: regenerate the "tears appetite" and "moongiaro" scenes, drop "now" in s4, s56 and s61, and make s25 say "postmarketing reports".
  - Fatty Liver: thumbnail "MASH RESOLVED: 44–62% VS 10% PLACEBO" with subtext "ONE PHASE 2 BIOPSY TRIAL · NOT AN APPROVED USE".
  - Mounjaro vs Trulicity: s9 says non-inferior against an active drug, and the video needs a watch-next target.
  - Wegovy Pill: respell semaglutide, remix to 0.02 or lower, and fix OASIS 4 to 64 weeks of treatment (71 in total). Make s50 "Stop using WEGOVY…". Watch-next = ssb7Zcs3KSY.
- **Every source has its own working URL and the date printed on that document, written into the source title.**
  - Never use a placeholder, a staff note, another drug's date or a date from this list without checking it.
  - Undated sources were found 2 times: C1 12-18 S2 and C1 12-22 S2. L3 11-26 failed with Zepbound's date on Mounjaro. About 13 findings in total.
  - If you can't read a printed date, use a version or page of that source that shows one.
  - Known dates:
    - Mounjaro: "Revised: 8/2026"
    - Zepbound Prescribing Information: "Revised: 12/2026". The DailyMed guide page shows both 11/2026 and 12/2026, so cite the date printed on the guide section itself.
    - Ozempic: "Revised: 5/2026"
    - Wegovy guide: "Revised: 6/2026"
    - Foundayo Medication Guide: "Issued: 07/2026"
    - Glemway: read the date off its own US Prescribing Information and Medication Guide.
- **Give every result its exact scope:**
  - Obesity trials: adults with obesity, or with overweight plus a weight-related condition. Prediabetes alone is not an approved use.
  - Zepbound pooled label data: Study 1 (no type 2 diabetes) plus Study 2 (adults with type 2 diabetes and BMI 27 or higher), "with or without Type 2 Diabetes", "for up to 72 weeks". Dropping this scope was flagged in 12-22 and earlier pieces.
  - SURMOUNT-1: the comparator is placebo plus counseling.
  - SURMOUNT-4: +14.0% regain on placebo, still 9.9% below baseline. The 3:1 fat-to-lean split comes from the 160-person substudy.
  - SELECT: adults 45+ with CV disease and BMI 27+, without diabetes, about 40 months of follow-up.
  - SURPASS-CVOT: 12.2% vs 13.1%, HR 0.92, non-inferior.
  - Foundayo: 10.3% vs 2.7% stopped because of adverse events.

_Updated 2026-12-22 from 3 QA records in this window (carousels 12-15, 12-18 and 12-22; 1 held). Video rules are carried over from the 37 records of 11-25 to 12-08._

_Updated 2026-12-22 from 3 QA records._
