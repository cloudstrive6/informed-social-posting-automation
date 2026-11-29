_Based on 77 QA records from 2026-11-16 to 2026-11-29: 45 Shorts, 28 long videos and 4 carousels, all about GLP-1. One record is new since the last pass: **L3 Semaglutide (Wegovy) and Heart Attack and Stroke (11-29)**. It was held for three reasons:_
- _The voice misread the drug names: "tirzepatide Mounjaro" came out as "entire zep a tite mone jro"._
- _The SELECT hazard ratio 0.80 was spoken as "eighty"._
- _Masking measured 0.029._

_It also repeated the wrong-scene fault: a shot showed a later scene's "About 40 months" tag. It drew a torus where the shot list asked for "woman thinking", and it used the banned cabinet strip._

_**Main problem: the final audio. Masking and misread names cause most holds.** All six pieces from 11-29 measured over 0.02 masking: L1 0.027, L2 0.119, L3 0.029, S1 0.038, S2 0.051 and S3 0.04. Four were held. Two were marked "ready" while still over the limit (S1, S2). Two of the three long videos on 11-29 were held for misread drug names. The visual and caption faults haven't changed: floating heads, abstract shapes drawn instead of named people, the raw "Label" tag, spelled-out numbers, banned bubble, starfield and ornament backdrops, and daytime rooms on night beats._

_**20 held or failed in this window:**_
- _4 for beat drift: L1 and L2 11-16, L1 11-21, L1 11-23. Every long render from 11-24 to 11-29 passed beat sync._
- _10 for audio, narration or masking: S1 11-16, L1 11-22, S3 11-22, L1 11-25, L1 11-26, S1 11-26, L1 11-29, L2 11-29, L3 11-29, S3 11-29._
- _5 for sources or fact-check: C1 11-20, Foundayo 11-20 and 11-21, L2 11-26, L3 11-26._
- _1 for packaging: L3 11-25._

_**Ignore:** any finding that cites a 170-word or 90 s Shorts limit, and the link-promise finding on S3 11-16 (its content date is before 2026-11-17). For timing, only the automatic beat-sync gate counts._

_**Shorts closing (owner OK 2026-11-12; applies to content dates from 2026-11-17):** no subscribe line or card, no "link in the description" line or card, and no promise of a full video. This applies to re-renders of older scripts too. Never add any of them back._

### Motion Designer
- **Masking is a ship-blocker. Measure it last, on the final file, and never mark a piece "ready" above 0.02.**
  - Aim for 0.015 or lower. Re-measure after every re-render.
  - Duck the music under all narration. Never put a stinger or SFX on a spoken number, drug name or safety line.
  - If a piece is still over 0.02 after one remix, lower the music bed for the whole piece. If it is over 0.05, rebuild the mix from a quiet bed instead of remixing.
  - Evidence: 15 pieces over 0.02. 8 were held: S1 11-16, S3 11-22, L1 11-22, S1 11-26, and L1, L2 (0.119), L3 and S3 on 11-29. The other 7 went out marked "ready" over the limit, most recently S1 11-29 at 0.038 and S2 11-29 at 0.051. Every piece on 11-29 was over the limit.
- **Before handoff, run speech-to-text on every scene and compare it with the script.**
  - Check the drug names first: tirzepatide, semaglutide, oral semaglutide, orforglipron, dulaglutide, Mounjaro, Zepbound, Ozempic, Wegovy, Foundayo. Pay extra attention when two names sit side by side ("tirzepatide Mounjaro").
  - Then check every number, including decimals and hazard ratios (0.80 must not be heard as "eighty"), plus every unit, "point", acronym, contraction, possessive or plural ("labels" vs "label's"), and "vs".
  - If a name or number is misheard, regenerate that scene with a phonetic respelling, then re-time and re-check it. A misheard name or number is a ship-blocker. Never hand it off with a note.
  - Evidence: misheard drug names in 7 long videos, 4 of them held:
    - "tears appetite" (L1 11-25, L1 11-26) and "moongiaro" (L1 11-26)
    - "found ao" (L1 11-27)
    - "tears epitide" and "some agglutide" (L2 11-23)
    - "semi un drill tide" (L1 11-29)
    - "entire zep a tite mone jro" and HR "eighty" (L3 11-29)
    - Subtitle mismatches from "vs" (S3 11-28) and "label's" (S2 11-29).
- **Every scene has voice from its first word to its last,** including the closing scene and the Short's hook (3 holds: S1 11-16, L1 11-22, S3 11-22).
- **Check beat sync and scene content on the long-form render, not on the plan.**
  - Re-time every cut from the final word timestamps, and again after any scene is regenerated. Fix any cut that is more than 0.5 s off.
  - Check every shot's text, tags and art against its own scene ID. The renderer pulls another scene's content into shots that share a layout.
  - Evidence: 4 beat-sync holds (the plans were 99–100% on time; the renders were 76–93%). Wrong-scene content 6 times: L2 11-16, L1 11-21, L1 11-23, L1 11-28 shot 13, L2 11-29 shot 1, and L3 11-29 (the "About 40 months" tag).
- **Build captions and tags from the script's on-screen text field, never from the narration.**
  - Numbers are digits that match the stat pill.
  - Before render, search for POINT, PERCENT, TWENTY, NINE, SEVENTY, SIXTEEN, "TYPE TWO", "SURMOUNT ONE", any [bracketed] note, and the raw tag word "Label". Replace "Label" with the document's real name, e.g. "Wegovy label".
  - Evidence: spelled-out numbers in about 14 Shorts, most recently "NINE PERCENT" in S2 11-29. "TYPE TWO" 5 times. The raw "Label" tag 4 times (S3 11-20, S2 11-21, S3 11-24, S3 11-29).
- **The closing safety cards are fixed and pre-split. Never run them through the auto-splitter.**
  - "NOT PERSONAL ADVICE, SO ASK YOUR PRESCRIBER." is one card.
  - The don't-stop line is exactly two cards: "FOR ANYTHING THAT ISN'T ONE OF THOSE EMERGENCY SIGNS" / "DON'T STOP OR CHANGE YOUR MEDICINE ON YOUR OWN." Use "THAT EMERGENCY SIGN" when only one sign is named.
  - The emergency card keeps the guide's full wording, including "healthcare provider", "right away", "stomach area" and "with or without vomiting".
  - Each sign card is one whole sign ending on a period. Read the last 4 cards of every Short before handoff.
  - Evidence: the advice card was split at the comma 12 times; the don't-stop line was broken about 9 times.
- **Every other caption card is one whole clause on 2 lines or fewer.**
  - Never end a card on a comma, dash, colon, semicolon, bare number or possessive.
  - Never end a card on THE, A, AS, CAN, LET, ABOUT, HOW, WHEN, HAVE, THOSE, TAKE, TYPE, YOUR, POINT, ISN'T, DON'T or DOESN'T.
  - Never split a compound across cards (e.g. "BLOOD / PRESSURE").
  - Evidence: found in nearly every Short, including all three Shorts on 11-29.
- **Tags:**
  - Clear the previous card, tags and bubbles (ghosted ones too) before the next card appears.
  - A tag never repeats the caption word under it ("Muscle" in S1 11-29, "Sleep clinician" in S1 11-27).
  - Shorts: tags stay above y 1150 and inside both edges, with 2 at most on screen at a time, never behind the caption pill.
  - Long-form: the bottom of every tag stays at y 1000 or less.
  - Labels are about 40px or larger and never truncated ("Pro", "…ation Guid", "…naglutide" on 11-29). No empty bubbles and no dash-placeholder rails.
  - Evidence: about 120 Shorts overlap findings. About 405 long-form off-screen findings and 165 tiny-text findings.
- **Backdrops:**
  - No teal or green cabinet strips, no hanging ornament circles, and no starfield, bokeh or rising-bubble fields on any beat.
  - Night beats get a dark night room.
  - Evidence: cabinet strips or ornaments in about 33 pieces (L3 11-29); starfield, bokeh or bubbles in about 30 (L2 11-29); daytime rooms on night beats 7 times (twice in L2 11-29).
- **Draw people as whole characters with neck and shoulders, standing in front of the counter. Never let the counter, the tile strip or the frame edge crop them.**
  - Lock each character's skin tone, hair and outfit (L1 11-29 changed a skin tone).
  - Draw every person the shot list names. Never swap in a circle, torus, blob, faceless figure, outline or mascot. Examples: a torus for "woman yawning" (S2 11-29) and for "woman thinking" (L3 11-29); 2 blobs for "4 people" (L1 11-29); a heart inside a ghost outline (L2 11-29).
  - Frame 0.0 s shows the main character in full plus the hook's key elements. In long-form, the main character or hero fills about a third of the frame height in the first 30 s.
  - Every shot has a labelled hero that covers about 25% of the frame or more.
  - Evidence: floating heads in about 45 pieces, including all three long videos and S3 on 11-29; about 220 near-empty findings.

### Scriptwriters
- **Shorts length and closing.**
  - If the task sets a length arm, follow it. Otherwise write to the topic at 45–70 s, and never go over 160 spoken words.
  - Count the words by hand and log the exact count. The logged count was wrong 4 times.
  - Scene 1's narration holds the spoken hook (S3 11-22 was held for missing it).
  - The close runs in this order: "Not personal advice, so ask your prescriber.", then the emergency and don't-stop lines when the topic needs them, then the loop line.
  - Never promise a "full video" or a link in a Short (S2 11-25, S3 11-28).
- **Write narration exactly as it will be spoken.**
  - No digits and no abbreviations: write "versus", "milligrams", "type two". Spell decimals and hazard ratios digit by digit ("zero point eight zero"), because "0.80" was read as "eighty" (L3 11-29).
  - Spell out contractions outside the fixed lines (L1 11-28, L1 11-29 s76, L3 11-29 s67).
  - Avoid "label's" next to "labels"; reword it as "the label says" (S2 11-29, L3 11-29 s47).
  - Every spoken number names its comparator.
  - Keep it evergreen: never write "now", "new", dates, "is requiring", or "the only" for something that can change.
  - For hard drug names, give the voice a phonetic respelling in the TTS field. Don't stack a generic and a brand name back to back ("tirzepatide Mounjaro"); write "tirzepatide, sold as Mounjaro".
- **Copy the fixed safety lines exactly, and speak and show each one in full.**
  - The emergency line keeps "stop… and get medical help right away" and "healthcare provider", using the drug's own guide verb (Wegovy: "Stop using WEGOVY and get medical help right away"). Never drop "right away" from a card (L3 11-29 s42).
  - Pancreatitis wording is "with or without vomiting" for tirzepatide and "with or without nausea or vomiting" for Foundayo and Wegovy. Quote cards keep "(abdomen)".
  - Give the full allergy list and the gallbladder signs in the guide's order (wrong order in S2 11-26 and L3 11-29).
  - "Unless you've been told to limit fluids" is our own caveat. It gets no source tag and never goes inside a guide quote.
  - Never pair a safety line with dose-timing wording.
  - On a comparison of two drugs, the "what stays the same" part includes the shared boxed warning (MTC/MEN 2) (L2 11-29).
- **Keep each finding at its source's exact number, scope, verb and hedge, on every card and in every recap.**
  - SURMOUNT-1's comparator is "placebo plus counseling" on every card.
  - "Adverse events" and "adverse reactions" are never "side effects". "May be higher" never becomes "is higher". A median stays "median", and a mean follow-up stays "average follow-up".
  - Never add "most", "mostly", "many", "often", "similar", "even", "big" or "a few days".
  - Never tie a whole-trial rate to a named character ("people like Linda") as if it were a subgroup result (L3 11-29).
  - Never present slower stomach emptying as the cause, and never call our own arithmetic "the paper's result".
  - A use that isn't approved says so from the first card.
  - Tag a source only for what it actually measured.
  - Evidence: about 160 findings.
- **Run the muted-viewer test, starting with the opening card.**
  - The opening card names the exact drug (write "Wegovy pill", not "semaglutide pill") and shows sentence 1's answer with its hedge.
  - Every stat card names the measure, the drug and dose, both groups, the full population and the timeframe.
  - On-screen text is never narrower or weaker than the narration (S3 11-29 s7 dropped "stop using it").
  - Evidence: about 130 findings, in nearly every piece.

### Carousel Designer
- **Make a carousel only when the scheduler asks, and reuse verified Short text only.**
  - Quotes match the source character for character.
  - Use the label's term "adverse reactions", and keep each trial's full population in the recap.
  - Cite the date printed on the linked document. C1 11-20 was held for a staff note.
  - Evidence: all 4 carousels had findings.

### Social Copywriter & packaging
- **Thumbnail and title numbers show the drug and the comparator as separate figures. Never merge them into one range, and never drop the comparator.**
  - Write "44–62% VS 10% PLACEBO", not "10%–62%". The merged range caused the L3 11-25 hold. L3 11-29 showed "8.0%" with no comparator.
  - The subtext keeps the full population (SELECT: "ADULTS 45+, CV DISEASE, BMI 27+"). For a use that isn't approved, the subtext says so.
- **Long-form descriptions are complete viewer copy of 1,250 characters or fewer.**
  - Line 1 stays empty. Then come the safety block (the guide's full emergency wording), a quick answer that names both groups and the measure, and 2–3 sources.
  - When you quote the Medication Guide, cite it with its own URL.
  - End exactly on "…whether it's right for you." with no markup or placeholders.
  - Evidence: markup, a placeholder or a missing link 4 times; over length 3 times.
- **Name one watch-next target in the post notes of every long video and Short. The publisher adds the link. Never write a placeholder line.**
  - Follow the playbook's link list, and make sure the target matches the piece's drug and population.
  - Never link the home page or MQqAwUKAKSI.
  - Evidence: missing, wrong or a placeholder in 8 pieces, most recently L1 11-29.
- **Every caption field ends exactly on "Not personal advice. Talk to your doctor or prescriber about whether it's right for you."**
  - Hashtags and the don't-stop line go before it. Hashtags came after the disclaimer 4 times, most recently in S3 11-29.
  - The YouTube Short description and the TikTok caption carry the emergency and don't-stop lines too (S3 11-29 left both out).
  - Copy the emergency line in the script's own words. Never turn it into a question, and never put our fluid caveat inside the guide's quote (S2 11-29, S3 11-27).
  - Threads is about 300 characters: cut facts, never safety lines (over the limit in about 41 pieces).
- **Copy facts, measures, populations, hedges and attributions word for word from the verified script, on every platform and in the pinned comment.**
  - Never merge two hedged lines into a stronger one, and never drop "researchers think" (S1 11-29).
  - Never put our own tips under "the label says".
  - Never add openers the script doesn't have: questions, validation lines, "actually".
  - Evidence: about 175 findings, in every batch.
- **Titles, thumbnails, first lines and hashtags keep the video's hedge and scope.**
  - A meal or holiday is the setting, never the cause.
  - The only hashtags allowed are the generic names of drugs whose data the post reports. Never #Foundayo, #GLP1, #weightloss, #obesity, symptom tags or trial tags.
  - Evidence: about 72 pieces.

### Everyone
- **Never re-produce a video that is live or already made. Fix the known faults, then re-render or publish.**
  - **Already live; edit only the title, description or pinned comment:** Foundayo What to Expect (ssb7Zcs3KSY), Mounjaro vs Ozempic (SURPASS-2), Months 2–6, Zepbound Vial vs Pen (LH-HTtwKz5I), Semaglutide and Kidney Disease (pC3XshJTcis).
  - **Semaglutide (Wegovy) Heart Attack and Stroke (L3 11-29, held; don't script it again):**
    - Regenerate the "tirzepatide, sold as Mounjaro" scene with a phonetic respelling. Respell the hazard ratio as "zero point eight zero". Remix to 0.02 or lower, then re-run speech-to-text on every scene.
    - Remove the wrong-scene "About 40 months" tag from the early shot. Draw the woman thinking as a real woman, replace the cabinet strip, and make the opening heart hero bigger.
    - s2: give the full population (adults 45+, established CV disease, BMI 27 or more). s16: don't tie the rates to Linda. s42: keep "right away". s43–s44: list the allergy signs in the guide's order. s47: reword "label's". s48: use the label's subject. s67: spell out the contractions.
    - Thumbnail: "X% VS Y% PLACEBO", and the subtext gives 45+ and CV disease. Description: "an average follow-up of about 40 months".
  - **Ozempic vs Wegovy (L2 11-29, held, masking 0.119):**
    - Rebuild the mix from a quieter bed down to 0.02 or lower, then re-run speech-to-text on every scene.
    - Shot 1 must show its own two documents and the woman thinking, not shot 2's molecule.
    - Use dark rooms for the two night beats, replace the starfield, and draw whole characters.
    - Add the shared boxed warning (MTC/MEN 2) to "What stays the same". Don't call s55 a twist. Cite S3 as printed: "Revised: 6/2026".
  - **Starting the Wegovy Pill (L1 11-29, held):**
    - Regenerate both semaglutide scenes with a phonetic respelling, and remix to 0.02 or lower.
    - s4: complete the muted-viewer card. s5: give OASIS 4's scope (64 weeks of treatment, 71 in total; the full population). s51: say low blood sugar is also reported without type 2 diabetes.
    - s25: make clear the pill is taken with up to 4 oz of plain water. s50: use "Stop using WEGOVY…". s76: spell out the contractions.
    - The description keeps "with or without nausea or vomiting". Name a watch-next target in the post notes.
  - **Morning Coffee and the Wegovy Pill (S3 11-29, held):**
    - Remix to 0.02 or lower. Replace the "Label" tag and redraw the woman as a whole character.
    - Cards: s1 names the Wegovy pill, s3 says "at least 30 minutes", and s7 keeps the full guide wording.
    - Put the hashtags before the disclaimer, and add the safety lines to the YouTube and TikTok captions.
  - **Feeling Tired on Foundayo (S2 11-29, ready but 0.051):** remix before it ships, and fix the "label's" line. Use the digit 9 and draw the named women. The s4 card keeps "nausea". Move the fluid caveat outside the guide quote.
  - **"Ozempic Face" on Tirzepatide (S1 11-29, ready but 0.038):** remix before it ships. Remove the bubble backdrop and the ornaments, and fix the "Muscle" and "Pro" tags. s2: say "fast", not "big". Keep "researchers think" in every caption.
  - **Tirzepatide After 6 Months (L1 11-28):** every SURMOUNT-1 card says "placebo plus counseling". s2: add "adults". Shot 13: render the packages. s62: spell out the contractions. s54: drop the S4 tag. Give the Medication Guide its own URL.
  - **Backed Up on Foundayo (S2 11-28):** remix to 0.02 or lower, rebuild the fixed cards and fix the closing order. Use digits (24% vs 9%), log 155 words, and cite the guide as "Issued: 07/2026".
  - **Home Blood Pressure (S3 11-28):** write "versus" and cut the full-video promise in s8. Use digits and keep "BLOOD PRESSURE" on one card. Rebuild the don't-stop cards. The s1 card says "placebo plus counseling" and gives the population. Threads keeps the BP-medicine line.
  - **Heartburn at Night (S1 11-28):** use the digit 20 and rebuild the safety cards. Cite S4 as "Page last reviewed: 13 November 2026". Source black stools to the NHS rectal bleeding page.
  - **Foundayo and Sleep Apnea (L1 11-27):** regenerate the "found ao" scene. The s1 card says it isn't an approved use. Give the full population on s2, and the measure, units, drug and timeframe on s69. Description: 1,250 characters or fewer, with "average".
  - **Serious Risks (L1 11-26, held; until 2026-11-30):** don't script it again. Regenerate the "tears appetite" and "moongiaro" scenes. Drop "now" in s4, s56 and s61. s25: say "postmarketing reports". Cite the Medication Guide.
  - **SURPASS-CVOT (L2 11-26) and Oats and Fibre (L3 11-26), REVISE:** L2 s9: say it was non-inferior against an active drug. L3: use Mounjaro's 27 Aug 2026 date, and say prediabetes alone isn't an approved use.
  - **Fatty Liver / MASH (L3 11-25, held):** thumbnail "MASH RESOLVED: 44–62% VS 10% PLACEBO" with the subtext "ONE PHASE 2 BIOPSY TRIAL · NOT AN APPROVED USE". Fix the "Tirzepa" tag.
  - **Smaller re-renders:** Queasy the Morning After (S3 11-27) and Itchy Rash (S4 11-26): rebuild the safety cards. Hair Shedding (S1 11-26, held): remix.
  - **Backups (Injection Site 11-09, Burping 11-10; until 2026-11-30):** re-time both on the render before they ship.
- **Every source needs its own working URL and the date printed on that exact document, in the document's own words ("Revised" or "Issued").**
  - Never a placeholder, staff note, bare year or another drug's date.
  - The Medication Guide and the IFU each get their own URL. Find the quoted sentence before you cite it.
  - Known dates:
    - Mounjaro PI and Medication Guide: 27 Aug 2026 (SPL v40).
    - Zepbound: DailyMed 16 Nov 2026; printed "Revised: 11/2026".
    - Ozempic: printed PI "Revised: 5/2026".
    - Foundayo: label rev 7/2026; Medication Guide "Issued: 07/2026".
  - Evidence: about 100 findings.
- **Give every result its exact scope.**
  - The obesity trials enrolled adults with obesity, or with overweight plus a weight-related condition. Never write "no diabetes".
  - Pooled label data: Study 1 (no type 2 diabetes) plus Study 2 (type 2 diabetes only), with patients treated "for up to 72 weeks".
  - OASIS 4 (Wegovy pill): 64 weeks of treatment, 71 weeks in total. Wegovy low blood sugar is also reported without type 2 diabetes.
  - SELECT: adults 45 or older with preexisting CV disease (including past stroke or PAD) and a BMI of 27 or more, without diabetes. About 40 months is the average follow-up, not the time on treatment.
  - SURPASS-2: adults with type 2 diabetes on metformin, 40 weeks, each arm vs semaglutide 1 mg.
  - SURPASS-CVOT: 12.2% vs 13.1% (HR 0.92); non-inferior, not shown superior; no placebo group.
  - SURMOUNT-4: +14.0% regain on placebo, still 9.9% below baseline. The 75/25 split comes from the 160-person DXA substudy.
  - Pen: 21 days in total; press and hold for up to 10 seconds; only *loose* pens are banned from household trash.
  - Foundayo: −11.1% in Trial 1; 10.3% vs 2.7% stopped for adverse events at 36 mg.

_Updated 2026-11-29 from 77 QA records (all GLP-1, 11-16 to 11-29)._

_Updated 2026-11-29 from 77 QA records._
