_Based on 76 QA records from 2026-11-16 to 2026-11-29: 45 Shorts, 27 long videos and 4 carousels, all about GLP-1. One record is new since the last pass: **L2 Ozempic vs Wegovy (11-29)**. It was held for music masking at **0.119**, about 6× the limit (narration WER 0.18). That is the worst mix in the window._

_**Main problem: music masking.** All five pieces from 11-29 measured over 0.02: L1 0.027, L2 0.119, S1 0.038, S2 0.051 and S3 0.04. Three were held, and two were marked "ready" while still over the limit (S1, S2). L2 also showed the renderer's wrong-scene fault again: shot 1 showed shot 2's molecule. Visual and caption faults are unchanged: floating heads, abstract shapes drawn instead of named people, the raw "Label" tag, spelled-out numbers, banned bubble, starfield and ornament backdrops, and daytime rooms on night beats._

_**19 held or failed in this window:**_
- _4 for beat drift: L1 and L2 11-16, L1 11-21, L1 11-23. Every long render from 11-24 to 11-29 passed beat sync._
- _9 for audio, narration or masking: S1 11-16, L1 11-22, S3 11-22, L1 11-25, L1 11-26, S1 11-26, L1 11-29, L2 11-29, S3 11-29._
- _5 for sources or fact-check: C1 11-20, Foundayo 11-20 and 11-21, L2 11-26, L3 11-26._
- _1 for packaging: L3 11-25._

_**Ignore:** any finding that cites a 170-word or 90 s Shorts limit, and the link-promise finding on S3 11-16 (its content date is before 2026-11-17). Only the automatic beat-sync gate counts for timing._

_**Shorts closing (owner OK 2026-11-12, content dates from 2026-11-17):** no subscribe line or card, no "link in the description" line or card, and no promise of a full video. This applies to re-renders of older scripts too. Never add any of them back._

### Motion Designer
- **Masking is a ship-blocker. Measure it last, on the final file, and never mark a piece "ready" above 0.02.**
  - Aim for 0.015 or lower, and re-measure after every re-render.
  - Duck the music under all narration. Put no stinger or SFX on a spoken number, drug name or safety line.
  - If a piece is over 0.02 after one remix, lower the music bed for the whole piece. If it is over 0.05, rebuild the mix from a quiet bed rather than remixing.
  - Evidence: 14 pieces over 0.02, 7 of them held (S1 11-16, S3 11-22, L1 11-22, S1 11-26, L1 11-29, L2 11-29 at 0.119, S3 11-29). Seven more went out marked "ready" over the limit, most recently S1 11-29 at 0.038 and S2 11-29 at 0.051.
- **Before handoff, run speech-to-text on every scene and compare it with the script.**
  - Check drug names first: tirzepatide, semaglutide, oral semaglutide, orforglipron, dulaglutide, Mounjaro, Zepbound, Ozempic, Wegovy, Foundayo.
  - Then check every number, unit, "point", acronym, contraction, possessive or plural ("labels" vs "label's"), and "vs".
  - If a name is misheard, regenerate that scene with a phonetic respelling, then re-time and re-check it. A misheard name is a ship-blocker. Never hand it off with a note.
  - Evidence: misheard drug names in 6 long videos, 4 of them held: "tears appetite" (L1 11-25, L1 11-26), "moongiaro" (L1 11-26), "found ao" (L1 11-27), "tears epitide" and "some agglutide" (L2 11-23), and "semi un drill tide" (L1 11-29). Subtitle mismatches from "vs" (S3 11-28) and "label's" (S2 11-29).
- **Every scene has voice from its first word to its last,** including the closing scene and the Short's hook. (3 holds: S1 11-16, L1 11-22, S3 11-22.)
- **Check beat sync and scene content on the long-form render, not on the plan.**
  - Re-time every cut from the final word timestamps, and again after any scene is regenerated. Fix any cut more than 0.5 s off.
  - Check every shot's text and art against its own scene ID. The renderer pulls another scene's content into shots that share a layout.
  - Evidence: 4 beat-sync holds (plans 99–100% on time, renders 76–93%). Wrong-scene content 5 times: L2 11-16, L1 11-21, L1 11-23, L1 11-28 shot 13, and L2 11-29 shot 1.
- **Build captions and tags from the script's on-screen text field, never from the narration.**
  - Numbers are digits that match the stat pill.
  - Before render, search for POINT, PERCENT, TWENTY, NINE, SEVENTY, SIXTEEN, "TYPE TWO", "SURMOUNT ONE", any [bracketed] note, and the raw tag word "Label". Replace "Label" with the document's real name, e.g. "Wegovy label".
  - Evidence: spelled-out numbers in about 14 Shorts, most recently "NINE PERCENT" in S2 11-29; "TYPE TWO" 5 times; the raw "Label" tag 4 times (S3 11-20, S2 11-21, S3 11-24, S3 11-29).
- **The closing safety cards are fixed and pre-split. Never run them through the auto-splitter.**
  - "NOT PERSONAL ADVICE, SO ASK YOUR PRESCRIBER." is one card.
  - The don't-stop line is exactly two cards: "FOR ANYTHING THAT ISN'T ONE OF THOSE EMERGENCY SIGNS" / "DON'T STOP OR CHANGE YOUR MEDICINE ON YOUR OWN." Use "THAT EMERGENCY SIGN" when only one sign is named.
  - The emergency card keeps the guide's full wording, including "healthcare provider", "stomach area" and "with or without vomiting".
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
  - Shorts: tags stay above y 1150, inside both edges, 2 at most at a time, and never behind the caption pill.
  - Long-form: the bottom of every tag stays at y 1000 or less.
  - Labels are about 40px or larger and never truncated ("Pro", "…ation Guid" on 11-29). No empty bubbles and no dash-placeholder rails.
  - Evidence: about 120 Shorts overlap findings; about 395 long-form off-screen findings and 155 tiny-text findings.
- **Backdrops:**
  - No teal or green cabinet strips, no hanging ornament circles, and no starfield, bokeh or rising-bubble fields on any beat.
  - Night beats get a dark night room.
  - Evidence: cabinet strips or ornaments in about 32 pieces; starfield, bokeh or bubbles in about 30 (L2 11-29); daytime rooms on night beats 7 times (twice in L2 11-29).
- **Draw people as whole characters with neck and shoulders, standing in front of the counter. Neither the counter, the tile strip nor the frame edge crops them.**
  - Lock each character's skin tone, hair and outfit (L1 11-29 changed skin tone).
  - Draw every person the shot list names. Never swap in a circle, torus, blob, faceless figure, outline or mascot. Examples: S2 11-29 drew a torus for "woman yawning"; L1 11-29 drew 2 blobs for "4 people"; L2 11-29 drew a heart inside a ghost outline.
  - Frame 0.0 s shows the main character in full plus the hook's key elements. In long-form, the main character fills about a third of the frame height in the first 30 s.
  - Every shot has a labelled hero covering about 25% or more of the frame.
  - Evidence: floating heads in about 44 pieces, including L1, L2 and S3 11-29; about 215 near-empty findings.

### Scriptwriters
- **Shorts length and closing.**
  - If the task sets a length arm, follow it. Otherwise write to the topic at 45–70 s, and never go over 160 spoken words.
  - Count the words by hand and log the exact count. The logged count was wrong 4 times.
  - Scene 1's narration holds the spoken hook (S3 11-22 was held for missing it).
  - The close runs in this order: "Not personal advice, so ask your prescriber.", then the emergency and don't-stop lines when the topic needs them, then the loop line.
  - Never promise a "full video" or a link in a Short (S2 11-25, S3 11-28).
- **Write narration exactly as it will be spoken.**
  - No digits and no abbreviations: write "versus", "milligrams", "type two".
  - Spell out contractions outside the fixed lines (L1 11-28, L1 11-29 s76).
  - Avoid "label's" next to "labels": reword it as "the label says".
  - Every spoken number names its comparator.
  - Keep it evergreen: never write "now", "new", dates, "is requiring", or "the only" for something that can change.
  - For hard drug names, give the voice a phonetic respelling in the TTS field.
- **Copy the fixed safety lines exactly, and speak and show each one in full.**
  - The emergency line keeps "stop… and get medical help right away" and "healthcare provider", using the drug's own guide verb (Wegovy: "Stop using WEGOVY and get medical help right away").
  - Pancreatitis wording is "with or without vomiting" for tirzepatide and "with or without nausea or vomiting" for Foundayo and Wegovy. Quote cards keep "(abdomen)".
  - Give the full allergy list. List gallbladder signs in the guide's order.
  - "Unless you've been told to limit fluids" is our own caveat. It gets no source tag and is never placed inside a guide quote.
  - Never pair a safety line with dose-timing wording.
  - On a comparison of two drugs, the "what stays the same" part includes the shared boxed warning (MTC/MEN 2) (L2 11-29).
- **Keep each finding at its source's exact number, scope, verb and hedge, on every card and in every recap.**
  - SURMOUNT-1's comparator is "placebo plus counseling" on every card.
  - "Adverse events" and "adverse reactions" are never "side effects". "May be higher" never becomes "is higher". A median stays "median".
  - Never add "most", "mostly", "many", "often", "similar", "even", "big" or "a few days".
  - Never present slower stomach emptying as the cause, and never call our own arithmetic "the paper's result".
  - A use that isn't approved says so from the first card.
  - Tag a source only for what it actually measured.
  - Evidence: about 155 findings.
- **Run the muted-viewer test, starting with the opening card.**
  - The opening card names the exact drug (write "Wegovy pill", not "semaglutide pill") and shows sentence 1's answer with its hedge.
  - Every stat card names the measure, the drug and dose, both groups, the full population and the timeframe.
  - On-screen text is never narrower or weaker than the narration (S3 11-29 s7 dropped "stop using it").
  - Evidence: about 125 findings, in nearly every piece.

### Carousel Designer
- **Make a carousel only when the scheduler asks, and reuse verified Short text only.**
  - Quotes match the source character for character.
  - Use the label's term "adverse reactions" and keep each trial's full population in the recap.
  - Cite the date printed on the linked document. C1 11-20 was held for a staff note.
  - Evidence: all 4 carousels had findings.

### Social Copywriter & packaging
- **Thumbnail and title numbers show drug and comparator as separate figures. Never merge them into one range.**
  - Write "44–62% VS 10% PLACEBO", not "10%–62%". The merged range caused the L3 11-25 hold.
  - For a use that isn't approved, the subtext says so.
- **Long-form descriptions are complete viewer copy of 1,250 characters or fewer.**
  - Line 1 stays empty. Then come the safety block (the guide's full emergency wording), a quick answer naming both groups and the measure, and 2–3 sources.
  - When you quote the Medication Guide, cite it with its own URL.
  - End exactly on "…whether it's right for you." with no markup or placeholders.
  - Evidence: markup, a placeholder or a missing link 4 times; over length 3 times.
- **Name one watch-next target in the post notes of every long video and Short. The publisher adds the link. Never write a placeholder line.**
  - Follow the playbook's link list, and make sure the target matches the piece's drug and population.
  - Never link the home page or MQqAwUKAKSI.
  - Evidence: missing, wrong or a placeholder in 8 pieces, most recently L1 11-29.
- **Every caption field ends exactly on "Not personal advice. Talk to your doctor or prescriber about whether it's right for you."**
  - Hashtags and the don't-stop line go before it (hashtags came after the disclaimer 4 times, most recently S3 11-29).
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
  - Hashtags are only the generic names of drugs whose data the post reports. Never #Foundayo, #GLP1, #weightloss, #obesity, symptom tags or trial tags.
  - Evidence: about 72 pieces.

### Everyone
- **Never re-produce a video that is live or already made. Fix the known faults, then re-render or publish.**
  - **Already live; edit only the title, description or pinned comment:** Foundayo What to Expect (ssb7Zcs3KSY), Mounjaro vs Ozempic (SURPASS-2), Months 2–6, Zepbound Vial vs Pen (LH-HTtwKz5I), Semaglutide and Kidney Disease (pC3XshJTcis).
  - **Ozempic vs Wegovy (L2 11-29, held, masking 0.119):**
    - Rebuild the mix from a quieter bed down to 0.02 or lower, then re-run speech-to-text on every scene.
    - Shot 1 must show its own two documents and the woman thinking, not shot 2's molecule.
    - Use dark rooms for the two night beats and replace the starfield. Draw whole characters.
    - Add the shared boxed warning (MTC/MEN 2) to "What stays the same". Don't call s55 a twist. Cite S3 as printed: "Revised: 6/2026".
  - **Starting the Wegovy Pill (L1 11-29, held):**
    - Regenerate both semaglutide scenes with a phonetic respelling, and remix to 0.02 or lower.
    - s4: complete the muted-viewer card. s5: give OASIS 4's scope (64 weeks of treatment, 71 in total; the full population). s51: low blood sugar is also reported without type 2 diabetes.
    - s25: make clear the pill is taken with up to 4 oz of plain water. s50: use "Stop using WEGOVY…". s76: spell out the contractions.
    - The description keeps "with or without nausea or vomiting". Name a watch-next target in the post notes.
  - **Morning Coffee and the Wegovy Pill (S3 11-29, held):**
    - Remix to 0.02 or lower. Replace the "Label" tag and redraw the woman as a whole character.
    - Cards: s1 names the Wegovy pill; s3 says "at least 30 minutes"; s7 keeps the full guide wording.
    - Hashtags go before the disclaimer, and the YouTube and TikTok captions add the safety lines.
  - **Feeling Tired on Foundayo (S2 11-29, ready but 0.051):** remix before it ships and fix the "label's" line. Use the digit 9 and draw the named women. The s4 card keeps "nausea". Move the fluid caveat outside the guide quote.
  - **"Ozempic Face" on Tirzepatide (S1 11-29, ready but 0.038):** remix before it ships. Remove the bubble backdrop and the ornaments, and fix the "Muscle" and "Pro" tags. s2: say "fast", not "big". Keep "researchers think" in every caption.
  - **Tirzepatide After 6 Months (L1 11-28):** every SURMOUNT-1 card says "placebo plus counseling". s2: add "adults". Shot 13: render the packages. s62: spell out the contractions. s54: drop the S4 tag. Give the Medication Guide its own URL.
  - **Backed Up on Foundayo (S2 11-28):** remix to 0.02 or lower, rebuild the fixed cards and fix the closing order. Use digits (24% vs 9%), log 155 words, and cite the guide as "Issued: 07/2026".
  - **Home Blood Pressure (S3 11-28):** write "versus" and cut the full-video promise in s8. Use digits and keep "BLOOD PRESSURE" on one card. Rebuild the don't-stop cards. The s1 card says "placebo plus counseling" and gives the population. Threads keeps the BP-medicine line.
  - **Heartburn at Night (S1 11-28):** use the digit 20 and rebuild the safety cards. S4: "Page last reviewed: 13 November 2026". Source black stools to the NHS rectal bleeding page.
  - **Foundayo and Sleep Apnea (L1 11-27):** regenerate the "found ao" scene. The s1 card says it isn't an approved use. Give the full population on s2, and the measure, units, drug and timeframe on s69. Description: 1,250 characters or fewer, with "average".
  - **Serious Risks (L1 11-26, held; until 2026-11-30):** don't script it again. Regenerate the "tears appetite" and "moongiaro" scenes. Drop "now" in s4, s56 and s61. s25: "postmarketing reports". Cite the Medication Guide.
  - **SURPASS-CVOT (L2 11-26) and Oats and Fibre (L3 11-26), REVISE:** L2 s9: say non-inferior against an active drug. L3: use Mounjaro's 27 Aug 2026 date, and say prediabetes alone isn't an approved use.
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
  - SELECT: preexisting CV disease and a BMI of 27 or more, without diabetes.
  - SURPASS-2: adults with type 2 diabetes on metformin, 40 weeks, each arm vs semaglutide 1 mg.
  - SURPASS-CVOT: 12.2% vs 13.1% (HR 0.92); non-inferior, not shown superior; no placebo group.
  - SURMOUNT-4: +14.0% regain on placebo, still 9.9% below baseline. The 75/25 split is from the 160-person DXA substudy.
  - Pen: 21 days in total; press and hold for up to 10 seconds; only *loose* pens are banned from household trash.
  - Foundayo: −11.1% in Trial 1; 10.3% vs 2.7% stopped for adverse events at 36 mg.

_Updated 2026-11-29 from 76 QA records (all GLP-1, 11-16 to 11-29)._

_Updated 2026-11-29 from 76 QA records._
