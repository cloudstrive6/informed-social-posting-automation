_Based on 76 QA records from 2026-11-17 to 2026-11-30: 45 Shorts, 27 long videos and 4 carousels, all about GLP-1. The 11-16 records have dropped out of the window. **4 records are new since the last pass, all from 11-30, and all are "ready":** L1 Tirzepatide Myths (the re-render of L4 11-29), S1 Feeling Weaker, S2 Threw Up on Foundayo and S3 Shaky or Sweaty._

_**What changed.** Audio is clean for the first time. On 11-30 all four pieces measured 0.012 masking or less (L1 0.011), and none had a misread drug name. On 11-29, 7 of 8 pieces were over 0.02. Keep the quiet bed and the phonetic respellings, because they worked. The faults that remain are visual and caption faults, and they haven't changed: floating heads, named people drawn as donuts or blobs, shot-list elements missing, starfield, ornament and dash-rail backdrops, daytime rooms on night beats, spelled-out numbers, cards ending on commas, and no watch-next target on a long video (again on L1 11-30)._

_**18 held or failed in this window:**_
- _2 for beat drift: L1 11-21, L1 11-23. Every long render from 11-24 on passed._
- _10 for audio or narration: L1 11-22, S3 11-22, L1 11-25, L1 11-26, S1 11-26, and L1, L2, L3, L4 and S3 on 11-29._
- _5 for sources or fact-check: C1 11-20, L1 11-20, L2 11-21, L2 11-26, L3 11-26._
- _1 for packaging: L3 11-25. L4 11-29 was also held partly because packaging never ran._

_**Ignore:**_
- _Any finding that cites a 170-word or 90 s Shorts limit._
- _Offset-beat or wrong-beat findings from records up to 2026-11-09 (a QA frame-order bug). For timing, only the automatic beat-sync gate counts._

_**Shorts closing (owner OK 2026-11-12; content dates from 2026-11-17, including re-renders of older scripts):** no subscribe line or card, no "link in the description" line or card, and no promise of a full video. Never add any of them back._

### Motion Designer
- **Masking is a ship-blocker. Measure it last, on the final file, and never mark a piece "ready" above 0.02.**
  - Aim for 0.015 or lower, and re-measure after every re-render.
  - Duck the music under all narration. Never put a stinger or SFX on a spoken number, drug name or safety line.
  - Over 0.02 after one remix: lower the bed for the whole piece. Over 0.04: rebuild the mix from a quiet bed.
  - The quiet-bed mixes on 11-30 all came in at 0.012 or lower. Use them as the default.
  - Evidence: 15 pieces over 0.02. 8 were held (L1 and S3 11-22, S1 11-26, and L1, L2 0.119, L3, L4 and S3 on 11-29). 7 went out "ready" while over the limit (S2 11-20 0.054, S1 11-22, S1 11-23, L2 11-23, S2 11-28, and S1 0.038 and S2 0.051 on 11-29).
- **Run speech-to-text on every scene before handoff and compare it with the script. A misheard drug name or number is a ship-blocker. Never hand it off with a note.**
  - Check drug names first, especially where two names sit side by side ("tirzepatide, sold as Mounjaro"). Then check numbers, decimals and hazard ratios, then units, acronyms, contractions, "label's" vs "labels", and "vs".
  - If anything is misheard, regenerate that scene with a phonetic respelling, then re-time and re-check it.
  - Evidence: misread drug names in 6 long videos, 4 of them held: "tears epitide"/"some agglutide" (L2 11-23), "tears appetite" (L1 11-25, L1 11-26), "moongiaro" (L1 11-26), "found ao" (L1 11-27), "semi un drill tide" (L1 11-29), "entire zep a tite mone jro" and 0.80 heard as "eighty" (L3 11-29). Other mismatches: "tenmg" (L1 11-19), "gip" (L3 11-21), "vs" (S3 11-28), "label's" (S2 11-29).
- **Every scene has voice from its first word to its last,** including the closing scene and the Short's hook (2 holds: L1 11-22, S3 11-22).
- **Check beat sync, scene content and shot-list elements on the render, not on the plan.**
  - Re-time every cut from the final word timestamps, and again after any scene is regenerated. Fix any cut more than 0.5 s off.
  - Check every shot's text, tags and art against its own scene ID. The renderer pulls another scene's content into shots that share a layout.
  - Tick off every element on the shot list in the frame. A missing element is a fault, not a simplification.
  - Evidence: 2 beat-sync holds. Wrong-scene content in 6 pieces (L1 11-21, L1 11-23, L1 11-28 shot 13, L2 11-29 shot 1, L3 11-29, S4 11-29). Missing elements in about 8 long videos, most recently L1 11-30 (balance scales, pot, calendar, biceps and the second package all missing).
- **Build captions and tags from the script's on-screen text field, never from the narration. Numbers are digits that match the stat pill.**
  - Before render, search for POINT, PERCENT, ONE, TWO, NINE, TWENTY, SEVENTY, SIXTEEN, "TYPE TWO", "SURMOUNT ONE", any [bracketed] note, and the raw tag "Label". Replace "Label" with the document's real name, e.g. "Wegovy label".
  - Evidence: spelled-out numbers in about 16 Shorts, most recently "IN ONE SEVENTY-TWO", "ZERO POINT" and "TYPE TWO" (S3 11-30). The raw "Label" tag 4 times (S3 11-20, S2 11-21, S3 11-24, S3 11-29).
- **The closing safety cards are fixed and pre-split. Never run them through the auto-splitter.**
  - "NOT PERSONAL ADVICE, SO ASK YOUR PRESCRIBER." is one card.
  - The don't-stop line is exactly two cards: "FOR ANYTHING THAT ISN'T ONE OF THOSE EMERGENCY SIGNS" / "DON'T STOP OR CHANGE YOUR MEDICINE ON YOUR OWN." Use "THAT EMERGENCY SIGN" only when exactly one sign was named. Never end either card on a comma.
  - The emergency card keeps the guide's full wording ("healthcare provider", "right away", "stomach area", "with or without vomiting"). Each sign card is one whole sign ending on a period.
  - Read the last 4 cards of every Short before handoff.
  - Evidence: the advice card was split about 12 times. The don't-stop line was broken about 10 times (latest S4 11-29). The emergency card was cut short 4 times (L1 11-25, S3 11-25, L4 11-26, S4 11-29).
- **Every other caption card is one whole clause on 2 lines or fewer, and it must read correctly on its own.**
  - Never end a card on a comma, dash, colon, semicolon, bare number or possessive.
  - Never end a card on THE, A, AS, CAN, LET, ABOUT, HOW, WHEN, HAVE, THOSE, TAKE, TYPE, YOUR, POINT, ISN'T, DON'T or DOESN'T.
  - Never split a compound across cards ("BLOOD / PRESSURE").
  - Compare every card with its script line, word for word. S2 11-30 rendered "YOU DID WRONG.", which reverses the meaning.
  - Evidence: in nearly every Short, including all three on 11-30.
- **Tags:**
  - Clear the previous card, tags and bubbles (ghosted ones too) before the next card appears. S1 11-30 had 9 overlap findings from tags bleeding across cuts.
  - A tag never repeats the caption word under it ("Muscle" S1 11-29, "Sleep clinician" S1 11-27).
  - Shorts: tags stay above y 1150 and inside both edges, with at most 2 at a time and never one behind the caption pill. Long-form: the bottom of every tag stays at y 1000 or less.
  - Labels are about 40px or larger and never truncated ("Pro", "…naglutide", "Tirzepa").
  - No empty bubbles and no dash-placeholder rails (L4 11-25, L1 11-30).
  - Evidence: about 125 Shorts overlap findings, about 390 long-form off-screen findings and about 170 tiny-text findings.
- **Backdrops:**
  - No teal or green cabinet strips, no hanging ornament circles, and no starfield, bokeh or rising-bubble fields on any beat.
  - Night beats get a dark night room, never the daytime striped room with a moon icon.
  - Evidence: cabinet strips or ornaments in about 33 pieces (latest S3 11-30, L1 11-30). Starfield, bokeh or bubbles in about 30 (S1 and S2 11-30). Daytime rooms on night beats in 7 pieces (L1 11-18, L2 11-22, L1 11-26, S1 11-27, L1 11-28, L2 11-29, L1 11-30).
- **Draw people as whole characters with neck and shoulders, standing in front of the counter. Never let the counter, the tile strip or the frame edge crop them.**
  - Lock each character's skin tone, hair and outfit (broken in L1 11-17, S2 11-19, S1 11-23, L1 11-29).
  - Draw every person the shot list names as a person with a face. Never swap in a circle, torus, donut, blob, faceless mannequin, ghost outline or mascot. Recent examples: 4 donut women (S4 11-29), a donut "woman thinking" and a ghost outline (S2 11-30), faceless mannequins (L1 11-30), a skin blob for "body" (S1 11-30).
  - Never put a mascot on top of a person's face (S3 11-20, S3 11-27).
  - In long-form, the hero fills about a third of the frame height in the first 30 s. Every shot has a labelled hero covering about 25% of the frame or more.
  - Evidence: floating heads in about 45 pieces, including S2 and S3 on 11-30. A shape in place of a named person in about 14 pieces. About 215 near-empty findings.
- **Shorts opening: frame 0.0 s shows the named hook character in full plus the hook's key elements, and the picture changes by 2.5 s.**
  - Evidence: S3 11-30 opened on a blood cell with no "anxious woman". Static opening holds of 2.9 s (S2 11-18), 2.8 s (S2 11-25) and 2.7 s (S3 11-30).

### Scriptwriters
- **Shorts length and closing.**
  - Follow the task's length arm. Otherwise write 55–70 s and 135–160 spoken words, never more than 160.
  - Count the words by hand and log the exact count (wrong 4 times: S2 11-23, S2 11-25, S1 11-27, S2 11-28).
  - Scene 1's narration holds the spoken hook (S3 11-22 was held without it).
  - The close runs in this order: "Not personal advice, so ask your prescriber.", then the emergency and don't-stop lines when the topic needs them, then the loop line.
  - Never promise a "full video" or a link (S2 11-25, S3 11-28). No standalone validation line ("you did nothing wrong", S2 11-30).
- **Write narration exactly as it will be spoken.**
  - No digits and no abbreviations: write "versus", "milligrams", "type two".
  - Spell decimals and hazard ratios out digit by digit ("zero point eight zero").
  - Spell out contractions outside the fixed lines (L1 11-28, L1 11-29, L3 11-29, L1 11-30 s62, S1 11-24, S1 11-25).
  - Write "the label says", never "label's". Put a phonetic respelling for every drug name in the TTS field.
  - Write "tirzepatide, sold as Mounjaro", never the two names back to back.
  - Every spoken number names its comparator.
  - Stay evergreen: no "now", "new", dates, "is requiring" or "the only".
- **Copy the fixed safety lines exactly, and speak and show each one in full.**
  - The emergency line keeps "stop… and get medical help right away" and "healthcare provider", using the drug's own guide verb (Wegovy: "Stop using WEGOVY…"; Foundayo: "Stop taking FOUNDAYO…").
  - Pancreatitis: "with or without vomiting" for tirzepatide; "with or without nausea or vomiting" for Foundayo and Wegovy. Quote cards keep "(abdomen)".
  - Give the allergy list and the gallbladder signs in full, in the guide's order (wrong in S2 11-26, L3 11-29).
  - Low blood sugar: "may be higher… such as a sulfonylurea or insulin", in that order. The label also reports it in adults without type 2 diabetes (S3 11-24, S1 11-22, S3 11-30, L1 11-29).
  - "Unless you've been told to limit fluids" is our own caveat: no source tag, never inside a guide or NHS quote. End the attributed sentence first (S3 11-27, S4 11-29).
  - Never pair a safety line with dose-timing wording. A two-drug comparison lists the shared MTC/MEN 2 boxed warning under "what stays the same".
- **Keep each finding at its source's exact number, scope, verb and hedge, on every card and in every recap.**
  - SURMOUNT-1's comparator is "placebo plus counseling". SURMOUNT-2's arms both had lifestyle support.
  - SURMOUNT-4's 75/25 lean/fat split comes from the 160-person DXA substudy. Say so where the split first appears (L1 11-30 s3, s8).
  - Use "adverse events" and "adverse reactions", never "side effects". An incidence is "more common", not "higher". "May be higher" stays "may". A median stays "median", an average stays "on average" (L1 11-30 s56).
  - Never add "most", "mostly", "many", "often", "similar", "even", "big" or "a few days". Never tie a whole-trial rate to a named character.
  - Never present slower stomach emptying as the cause. Never call our own arithmetic the paper's result. A use that isn't approved says so from the first card.
  - Tag a source only for the sentence it contains. Our own tips get no tag.
  - Evidence: about 160 findings.
- **Run the muted-viewer test, starting with the opening card.**
  - The opening card names the exact drug ("Wegovy pill") and shows sentence 1's answer with its hedge.
  - Every stat card names the measure, the drug and dose, both groups, the full population and the timeframe.
  - The caption shows the number the narrator is talking about.
  - On-screen text is never narrower than the narration, and list cards show every spoken item. Put both don't-stop cards in on_screen_text (S1 11-30 s8 held only one).
  - Evidence: about 130 findings, in nearly every piece.

### Carousel Designer
- **Make a carousel only when the scheduler asks, and reuse verified Short text only.**
  - Quotes match the source character for character.
  - Use "adverse reactions", and keep each trial's full population in the recap.
  - Cite the date printed on the linked document. C1 11-20 was held for a staff note in the date.
  - Evidence: all 4 carousels had findings.

### Social Copywriter & packaging
- **Packaging runs on every piece before handoff. Never send a video to the Editor-in-Chief without a checked title, thumbnail and description** (L4 11-29 hold).
  - Titles and first lines use only what the script says. S1 11-30 added "stairs", which the script never mentions. S3 11-23 tied vomiting to a meal size the Short never covers.
- **Thumbnail and title numbers show the drug and the comparator as separate figures.**
  - Write "44–62% VS 10% PLACEBO", never a merged range (the L3 11-25 hold) and never a bare number (L3 11-29 "8.0%").
  - The subtext keeps the full population (SELECT: "ADULTS 45+, CV DISEASE, BMI 27+") and says when a use isn't approved.
- **Long-form descriptions are complete viewer copy of 1,250 characters or fewer.**
  - Line 1 stays empty. Then the safety block (the guide's full emergency wording), a quick answer naming both groups and the measure, and 2–3 sources. A Medication Guide quote gets the guide's own URL.
  - End exactly on "…whether it's right for you.": no markup, no placeholder, no trailing newline.
  - Evidence: markup or placeholders in L1 11-17 and L4 11-25. Over or at the limit in L2 11-22, L1 11-27 and L1 11-30. Trailing newline in L1 11-30.
- **Name one watch-next target in the post notes of every long video and Short, from the playbook's link list, matching the piece's drug and population. Never write a placeholder line.**
  - Never link the home page or MQqAwUKAKSI.
  - Evidence: missing, wrong or a placeholder in 7 long videos and Shorts, most recently L1 11-29 and L1 11-30.
- **Every caption field ends exactly on "Not personal advice. Talk to your doctor or prescriber about whether it's right for you."**
  - Hashtags and the don't-stop line go before it (hashtags came after it 5 times, latest S3 11-29).
  - The YouTube Short description and the TikTok caption carry the emergency and don't-stop lines too (S3 11-29, S3 11-23).
  - Copy the safety lines in the script's own words. Never turn them into a question, never shorten the don't-stop line to "for anything else" (S4 11-29), and never put our fluid caveat inside a guide quote.
  - Any scripted safety-related line (birth control, BP medicines, when to contact the prescriber) goes on every platform with room (S4 11-29, S3 11-28, S2 11-30).
  - Threads is about 300 characters: cut facts, never safety lines (over the limit in about 40 pieces).
- **Copy facts, measures, populations, hedges and attributions word for word from the verified script, on every platform and in the pinned comment.**
  - Never merge hedged lines or drop "researchers think" or "the Medication Guide says" (S1 11-29, S3 11-30). Never list our own tips under "the label says".
  - Never add openers, questions, validation lines or engagement questions the script doesn't have (S4 11-29, S1 11-30).
  - The only hashtags allowed are the generic names of drugs whose data the post reports. Never #Foundayo, #GLP1, #weightloss, #obesity, #shorts, symptom tags or trial tags.
  - Evidence: about 180 wording findings and about 75 scope or hashtag findings, in every batch.

### Everyone
- **Never re-produce a video that is live or already made. Fix the known faults, then re-render or publish. Queue order and dates follow the playbook (until 2026-12-07).**
  - **Already live; edit only the title, description or pinned comment:** Foundayo What to Expect (ssb7Zcs3KSY), Mounjaro vs Ozempic (SURPASS-2), Months 2–6, Zepbound Vial vs Pen (LH-HTtwKz5I), Semaglutide and Kidney Disease (pC3XshJTcis).
  - **Tirzepatide Myths (L1 11-30, ready, masking 0.011): fix before it publishes.**
    - Name the watch-next target (Side Effects) and remove the trailing newline.
    - s3/s8: say it was the 160-person substudy. s52: say adults with type 2 diabetes. s56: say "on average". s28: say both arms had lifestyle support.
    - Replace the ornaments, the dash rails and the daytime night room.
  - **Starting the Wegovy Pill (L1 11-29, held; queue 1):**
    - Regenerate both semaglutide scenes with a phonetic respelling, and remix to 0.02 or lower.
    - s4: complete the muted-viewer card. s5: give OASIS 4's scope (64 weeks of treatment, 71 in total, full population).
    - s25: up to 4 oz of plain water. s50: "Stop using WEGOVY…". s51: low blood sugar is also reported without type 2 diabetes. s76: spell out the contractions.
    - Draw 4 people, not blobs, and keep the skin tone the same. The description keeps "with or without nausea or vomiting". Name a watch-next target in the post notes.
  - **Serious Risks (L1 11-26, held; queue 3; don't script it again):** regenerate the "tears appetite" and "moongiaro" scenes. Drop "now" in s4, s56 and s61. s25: "postmarketing reports". Cite the Medication Guide.
  - **Fatty Liver / MASH (L3 11-25, held; queue 4):** thumbnail "MASH RESOLVED: 44–62% VS 10% PLACEBO", subtext "ONE PHASE 2 BIOPSY TRIAL · NOT AN APPROVED USE". Fix the "Tirzepa" tag.
  - **SURPASS-CVOT (L2 11-26, REVISE; queue 5):** s9 says non-inferior against an active drug, not a "tougher test". Name a watch-next target. Oats (L3 11-26) is parked.
  - **Semaglutide (Wegovy) and Heart Attack and Stroke (L3 11-29, held; queue 6; don't script it again):**
    - Audio: respell "tirzepatide, sold as Mounjaro" and "zero point eight zero", remix to 0.02 or lower, then re-run speech-to-text.
    - Visuals: remove the wrong-scene "About 40 months" tag, draw the woman thinking as a woman, replace the cabinet strip, and make the opening heart bigger.
    - Script: s2 full population, s16 not tied to Linda, s42 "right away", s43–44 the guide's order, s47 "label's", s48 the label's subject, s67 contractions.
    - Packaging: thumbnail "X% VS Y% PLACEBO" with 45+ and CV disease. Description: "an average follow-up of about 40 months".
  - **Ozempic vs Wegovy (L2 11-29, held 0.119; queue 7):**
    - Rebuild the mix from a quiet bed. Shot 1 shows its own two documents and the woman thinking.
    - Use dark night rooms, replace the starfield, and draw whole characters.
    - Add the MTC/MEN 2 boxed warning to "What stays the same". Don't call s55 a twist. Cite "Revised: 6/2026".
  - **Shorts from 11-29 (playbook: remix before they post):**
    - S1 "Ozempic Face" (0.038): remove the bubbles and ornaments, fix the "Muscle" and "Pro" tags, say "fast", not "big", and keep "researchers think" in every caption.
    - S2 Tired on Foundayo (0.051): fix "label's", use the digit 9, draw the women, keep "nausea" on s4, and move the fluid caveat out of the quote.
    - S3 Wegovy Pill Coffee (held 0.04): replace the "Label" tag, draw a whole woman, s1 names the Wegovy pill, s3 "at least 30 minutes", s7 full guide wording; captions get the safety lines, with hashtags before the disclaimer.
    - S4 Loose Stools (ready): real women instead of donuts, remove the wrong-scene caption, full emergency card and two don't-stop cards, the full don't-stop line in captions, the birth-control line, and no engagement questions.
  - **S2 Threw Up on Foundayo (11-30, ready):** fix the "YOU DID WRONG." card, draw the woman thinking as a woman, and cut the validation line if it re-renders.
- **Every source needs its own working URL and the date printed on that exact document, in its own words ("Revised" or "Issued").**
  - Never a placeholder, a staff note (in the date or the title), a bare year or another drug's date. The Medication Guide and the IFU each get their own URL. Find the quoted sentence before you cite it.
  - Known dates:
    - Mounjaro PI and Medication Guide: 27 Aug 2026 (SPL v40), printed "Revised: 8/2026".
    - Zepbound: DailyMed 16 Nov 2026, printed "Revised: 11/2026".
    - Ozempic PI: "Revised: 5/2026".
    - Wegovy guide (L2 11-29): "Revised: 6/2026".
    - Foundayo: label rev 7/2026, Medication Guide "Issued: 07/2026".
  - Evidence: about 100 findings. Placeholder or staff-note dates in S2 11-17, S1 11-19, C1 11-20, S2 11-26, S1 11-28 and L4 11-29.
- **Give every result its exact scope.**
  - Obesity trials: adults with obesity, or with overweight plus a weight-related condition. Never "no diabetes" and never just "overweight" (S3 11-30).
  - Pooled label data: Study 1 (no type 2 diabetes) plus Study 2 (type 2 diabetes only), patients treated "for up to 72 weeks".
  - OASIS 4: 64 weeks of treatment, 71 weeks in total.
  - SELECT: adults 45+ with preexisting CV disease (including past stroke or PAD), BMI 27+, without diabetes. About 40 months is the average follow-up, not the time on treatment.
  - SURPASS-2: adults with type 2 diabetes on metformin, 40 weeks, vs semaglutide 1 mg.
  - SURPASS-CVOT: 12.2% vs 13.1% (HR 0.92). Non-inferior, not superior, and no placebo group.
  - SURMOUNT-4: +14.0% regain on placebo, still 9.9% below baseline on average. The 75/25 split is from the 160-person DXA substudy.
  - Pen: 21 days in total; press and hold for up to 10 seconds; only *loose* pens are banned from household trash.
  - Foundayo: −11.1% in Trial 1; 10.3% vs 2.7% stopped for adverse events at 36 mg.

_Updated 2026-11-30 from 76 QA records (all GLP-1, 11-17 to 11-30)._

_Updated 2026-11-30 from 76 QA records._
