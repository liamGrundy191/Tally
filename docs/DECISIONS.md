# Decisions

Decisions made after `docs/PLAN.md` was written, newest last. Each says what was decided, why, and where it came from.

**Risky decisions** bend a core rule on purpose. They are marked ⚠ RISKY and must be re-checked against real results before go-live: D30.

---

## D1 · T0.1 · API tests use Vitest, not Jest (Liam chose option A in Q1)

NestJS 12 is ES-modules only and uses Vitest as its default test runner; Jest cannot load it on Node 22. The plan chose Jest because it was the NestJS default, so the API follows the new default. The whole repo now uses Vitest.

## D2 · T0.1 · TypeScript 6, not 7

TypeScript 7 is out, but the ESLint TypeScript plugin does not support it yet. All packages are pinned to TypeScript 6.0.3. Move to 7 when typescript-eslint supports it.

## D3 · T0.1 · Docs moved into `docs/`

`PLAN.md` and `QUESTIONS.md` were in the repo root; they now live in `docs/`, where `CLAUDE.md` and the plan expect them.

## D4 · T0.2 · Field map coordinates are fractions of the marker frame

The plan says field positions are "fractions of the slip's width and height, measured from the top-left corner marker". `v1.ts` takes this literally: (0, 0) is the centre of the top-left marker and (1, 1) the centre of the bottom-right marker. Marker centres are what the image step finds on a scan, so crops come straight from the four found points, whatever the scan's size or skew.

## D5 · T0.2 · Slip layout: three per A4 page, no printed rules (Liam)

Liam found the A5 slip too large. Each slip is now a third of an A4 portrait page (210 × 99 mm), with dashed cut lines between them. The printed rules ("Black pen only", "No overwriting…", "Date = the day the shift started") are removed to save space; Liam judged they add little. Boxes stay 8.5 × 10 mm, so writing space is unchanged. Labels sit to the right of the boxes (Hebrew reading order); the start, end and total times share one row with labels above. Corner markers are 8 mm squares, 6 mm in from the slip edge to stay clear of printer margins. The `v1` mark sits beside the bottom-left marker.

## D6 · T0.2 · Fonts: Noto Sans Hebrew for Hebrew, Helvetica for English and digits

Noto Sans Hebrew (SIL Open Font License, file and licence in `packages/shared/assets/fonts/`) has only Hebrew letters, space, hyphen and geresh/gershayim. English labels, digits, ':' and '/' use the PDF's built-in Helvetica. A test checks every printed Hebrew character has a glyph.

## D7 · T0.2 · `pnpm ticket:pdf` runs TypeScript with Node's built-in type stripping

No extra tool (such as tsx) is added. `packages/shared` imports its own files with `.ts` extensions so Node can run them directly.

## D8 · T0.2 · poppler (`pdftoppm`) is a required tool for tests

CI installs `poppler-utils`. On Windows: `winget install oschwartz10612.Poppler`, then add its `Library\bin` folder to PATH. The Docker image will install it in Phase 4, as the plan says.

## D9 · Ticket · No last name on the ticket (owner)

The owner decided the last name is not needed. The ticket has one name field, first name (12 boxes); the rows below it moved up. The worker column in the export shows the first name, and `POSSIBLE_DUPLICATE` compares first names. (Replaced by D39: the Excel row is the confirmed English name.) Two different workers with the same first name at the same place on the same day (any hours, D44) will now always be asked about ("Keep both"), since there is no surname to tell them apart.

## D10 · T0.3 · Two new flags: FIELD_EMPTY and TIME_INVALID (Liam)

A blank box gets "The end time is empty" rather than "Could not read". A time that cannot exist (25:00, 08:75, "8.5" written as decimal hours, "8" with no minutes) gets `TIME_INVALID`. A name or workplace of only punctuation ("-") counts as empty. A field already flagged unreadable or disputed is not flagged empty as well.

## D11 · T0.3 · Duplicates: same date only; names match in any order or with an extra word (Liam)

(Replaced in part by D39 and D44: the same name on the same day always asks, whatever the times.) Liam chose same date only: a night shift entered twice with two different dates is not caught. Consecutive night shifts never overlap, so they are never flagged either way. Names match if they have the same words in any order ("דוד כהן" / "כהן דוד", Liam: yes), or if every word of one appears in the other ("דוד" / "דוד כהן", since the ticket has one name field). Back-to-back shifts (16:00 end, 16:00 start) do not overlap. If either ticket's times are unknown, it is asked about.

## D12 · T0.3 · Names: Hebrew and English are both fine (Liam)

Changes plan 4.1: an English name is no longer flagged. `SCRIPT_UNEXPECTED` is raised for anything else in a name: digits, other alphabets (Arabic, Russian), symbols, or Hebrew and English mixed in one name. Workplaces are not checked, since brand names may contain anything.

## D13 · T0.3 · How times are read

`HH:MM`, `H:MM`, `HHMM`, `HMM` and `HH.MM` are accepted; minutes must be two digits, so "8.5" and "8" are flagged, not guessed. "24:00" is accepted as an end time and means midnight (stored as 0); as a start time it is flagged. The two readings are compared by meaning: "8:30" and "08:30" agree.

## D14 · T0.3 · Dates are DD/MM/YY, checked in Israel time

Dates are day first, as printed on the ticket. Separators `/ . -` or none are accepted, and four-digit years from 1900 to 2099. "Today" for the future and too-old checks is the date in Asia/Jerusalem, not the server's clock (a server in UTC would think 01:00 in Israel is still yesterday). A date written month-first is caught only when it is impossible (11/18) or out of range; 05/11 versus 11/05 cannot be told apart by rules.

## D15 · T0.3 · Hours range uses start and end when the total is missing

`HOURS_OUT_OF_RANGE` checks the written total. If the total is missing, it checks end − start instead, so a 23-hour shift is still flagged. The missing total itself is flagged and is never filled in from start and end.

## D16 · T0.3 · What rules cannot catch (known limits)

Both readings agreeing on the same wrong value is caught only when it breaks a rule: a misread time usually breaks end − start = total, but a misread name, workplace or a date still inside the 45-day window does not. `REVIEW_EVERYTHING=true` covers this until real use shows otherwise; the Phase 0 runner measures it. On the night clocks change, the arithmetic uses clock time, so a leader who writes the real hours worked gets `TIME_MATH_MISMATCH` and a person confirms.

## D17 · T0.3 · Shifts under 2 hours are flagged (Liam)

Liam asked for short shifts to be flagged. `HOURS_OUT_OF_RANGE` now covers totals under `MIN_SHIFT_HOURS` (default 2) as well as 0 and totals over `MAX_SHIFT_HOURS`. Exactly 2:00 is not flagged. A very short total is more often a misreading (0:30 for 08:30) than a real shift.

## D18 · Ticket · Four slips per A4 page (Liam)

Removing the last name freed space, so Liam asked for four slips per page if they fit. Each slip is now a quarter of an A4 page (210 × 74.25 mm). To keep every box inside the corner-marker frame, boxes are 8.5 × 9 mm (were 10 mm tall) and the rows sit closer together. This replaces the slip size in D5.

## D19 · T0.4 · The reader lives in the shared package, server-side only

`TicketExtractor`, `AnthropicExtractor` and `FakeExtractor` are in `packages/shared/src/extraction`, imported as `@tally/shared/extraction`, so the Phase 0 runner and the worker use the same code. It is not exported from the main entry point, because it reads prompt files from disk and must never end up in the web app. Prompts are in `packages/shared/prompts/v1/`; a prompt change means a new `v2` folder, never an edit to `v1`, so every stored reading can be traced to the exact prompt that produced it.

## D20 · T0.4 · Model and answer format

- **Model:** `EXTRACTOR_MODEL` defaults to `claude-opus-5-5` (Anthropic's current default model) at effort `medium`. T0.6 measures accuracy and cost per ticket; a cheaper model is Liam's decision after that.
- **Answer format:** the model is held to the same schema the rules use, so a reply in any other shape is impossible or rejected.
- **What counts as a failed attempt:** an answer that does not validate, is cut off, or is a refusal. API errors (rate limits, outages) are passed on unchanged for the caller to retry.
- **The real model is recorded:** each reading records the model that actually answered.

## D21 · T0.4 · No automatic fallback to another model on a refusal

Anthropic recommends letting a declined request fall back to another model automatically. Here, a refused ticket is a failed attempt, and after retries it goes to a person (`EXTRACTION_ERROR`). This keeps one reader for every ticket and adds no beta feature. A refusal on a shift ticket should be very rare; T0.6 will show if it happens.

## D22 · T0.4 · `pnpm extract <image>` for one real reading

Shrinks the image (phone rotation applied, greyscale, longest side 2000 px), runs both passes on the whole ticket, and prints both readings, the flags and the cost. It does not straighten or crop yet (T0.5). It reads the API key from a local `.env`, which is never committed. TypeScript's `erasableSyntaxOnly` is on in `packages/shared` and `tools/poc`, so code stays runnable by Node directly.

## D23 · T0.5 · How a scan is prepared

- **Finding the markers.** The four corner markers are found as the largest solid dark squares that together form a rectangle with the ticket's proportions. Small print can never stand in for a missing marker, and the ticket must fill at least a quarter of the picture.
- **Upside-down and sideways scans.** The markers are symmetric, so these are told apart by the printed labels, which sit on the ticket's right-hand side.
- **Straightening.** A full perspective correction, so tilted and angled phone photos work.
- **What the AI receives.** The straightened ticket at 10 px/mm for pass A, and each field cut out at 12 px/mm with a 1.5 mm margin for pass B. Both are taken from the full-resolution image (up to 4000 px), not the 2000 px normalised copy, and are contrast-stretched to help dim photos.
- **Quality limits.** `IMAGE_DARK` below mean brightness 120; `IMAGE_BLURRY` below sharpness 50 (variance of the Laplacian, measured after the contrast stretch so lighting does not affect it). These are first values from four phone scans and blurred or darkened copies; they are retuned on the Phase 0 set.
- **Without markers.** When no markers are found, the whole normalised page is read and the ticket is flagged `MARKERS_NOT_FOUND`.
- **Commands.** `pnpm crops <scan>` saves the straightened ticket and crops to `scan-output/` (not committed) for checking by eye. `pnpm extract` now uses the same preparation and accepts multi-page PDFs.
- **Result on Liam's four tickets.** Every ticket was straightened correctly, but reading was about the same as before. The strict "any doubt means unreadable" instruction, not image quality, is what blocks cursive names and workplaces. That led to D24 and D25.

## D24 · Prompts v2 · Best-guess suggestions for unclear fields (Liam)

Changes plan principle 2. The extractor still returns `legible: false` whenever any character is uncertain, but it now also gives its best reading of the whole field as `suggestion`. A suggestion is never used as a value: the field stays flagged, and the reviewer sees the guess pre-filled and confirms or corrects it. When both readings suggest the same thing, that is the suggestion; when they differ, there is no suggestion and the reviewer sees both. Reason: on Liam's test tickets the AI marked every cursive name unreadable, which would mean a person typing almost every name.

## D25 · Prompts v2 · The agency's workplace list (Liam, with the agency owner)

- **The list.** The extractor receives the agency's workplaces and must name one entry exactly as `workplaceMatch`, or null. The answer format only allows list entries, so it cannot invent one.
- **When the workplace is accepted.** Both readings name the same entry, and every reading of the handwriting (value or suggestion) resembles it: at most max(2, 30% of the entry's length) letters different after name normalisation. The workplace is then set to the list entry, with no workplace reading flag. A crossed-out or overwritten workplace stays flagged.
- **When it is flagged.** Different entries; only one reading matching; no readable handwriting to compare; or handwriting that does not resemble the entry, so an entry is never forced onto the writing.
- **Two similar entries.** If the handwriting also resembles a second entry (for example בית שלו and בית שלב), the workplace is not accepted even when both readings agree: `MATCH_AMBIGUOUS` asks a person, with the matched entry suggested. Liam found this gap: two readings can make the same mistake.
- **Not on the list.** When neither reading matches any entry, `WORKPLACE_NOT_ON_LIST` asks whether it is a new workplace.
- **Where the list lives.** For now, `workplaces.txt` (one per line, kept off GitHub as it lists the agency's clients); later, an "upload Excel" screen in the app. No nicknames per entry yet.
- **Names.** See D28.
- **Versioning.** Prompts are now `v2`. The `v1` files are kept for the record but no longer match the answer format.

## D26 · Planning · The user chooses speed and reading quality, and sees the price (Liam)

- **Speed.** _Now_: tickets are read straight away. _Batch_: Anthropic's batch service, about half the price, with results usually within an hour and at most 24 hours. Tickets are reviewed later anyway, so batch suits most uploads.
- **Reading quality.** _Best_ uses the strongest model; _Standard_ uses a cheaper one. Each option says in plain words how it affects reading ("Standard: cheaper, more tickets may need a person"). Which model sits behind each option, and the per-ticket prices, are set from Phase 0 measurements, not assumed.
- **Price.** Before reading starts, the upload screen shows the estimated cost ("about $6 for 150 tickets"), from the measured average cost per ticket for the chosen options. The spending caps still apply. (Replaced by D38: no spending stop in batch mode.)
- **Measured so far.** The strongest model, read immediately, costs about 8 cents per ticket on Liam's four test tickets.

## D27 · Planning · A third read for unclear fields (Liam)

When either reading is unsure of a field, or the two disagree, a third independent read (pass C) reads those fields only. It can only improve the guess the reviewer sees. It never accepts a value or clears a flag, because one reading can be confidently wrong (Liam's tickets showed this twice) and two out of three agreeing is weaker than two out of two. It adds cost only on unclear tickets.

## D28 · Planning · Known names, from last month's export and from the same batch (Liam)

Names were the weakest field on Liam's tickets. The name decides who gets paid, so a wrong name must never slip through, but a flagged name only costs the reviewer a few seconds.

- **An uploaded names list, not a register.** The user uploads a list of first names (for now `names.txt`, later an Excel upload). Names are matched exactly like workplaces (D25): both passes must name the same entry, the writing must resemble it, and it must resemble no other entry. Many names have look-alikes (דנה / דינה), so those still go to a person, with the guess filled in. A name missing from the list is normal (workers change every month or two) and is not flagged.
- **Nothing is kept between jobs.** Saving names automatically was considered and rejected: too much for too little. Instead the export has a `שמות` sheet with each confirmed name once, and the user uploads it next time. The list lives in the user's own files. (Replaced by D42: the lists are stored, shared by all months.)
- **Names from the same batch.** One worker usually has several tickets in an upload. After the whole upload is read, names that raised no flag form a temporary list. An unclear name that resembles one of them is read again with those names on the list. Only names that came out of a clean reading are used, so one misread cannot spread to other tickets. The temporary list goes with the job.
- **Rejected or deferred.** A general list of common Israeli names (the workers' names are mostly not common ones, and a big list has look-alikes everywhere). Printing "block letters" on the ticket (not realistic for the shift leaders). One-click name buttons in the review screen (a maybe, to decide with the review screen).
- **Known limit.** Two workers really called the same name cannot be told apart by the name. The agency already handles this today.

## D29 · Planning · Read 2 sees the whole ticket as well as the boxes; look-alike tests (Liam)

- **Read 2.** It used to see only the cut-out boxes. On its own, a cut-out of a cursive four-letter Hebrew name was read as the English "KOIN": its cursive letters look like K, O, I, N, and reading them left to right reverses the word. Read 2 now gets the whole ticket for context, then each box enlarged. Its different wording keeps it independent from read 1. All prompts now warn that cursive Hebrew can look like Latin letters.
- **Look-alikes.** For names, only entries one letter apart count as look-alikes (two for names of 8 letters or more); two letters apart blocked clearly different short names such as הלן and הדס. Workplaces keep the stricter test, at Liam's request, because the list is short and two-letter pairs exist on it.

## D30 · ⚠ RISKY · An unclear total can be accepted when the times confirm it (Liam)

**The rule it bends:** "a guess is never a value" (plan principle 2, D24). This is the only exception.

**The rule.** The total worked is accepted without a person only when all of these hold: start and end were both read with certainty by both passes and raised no flag; the total's only flag is "unreadable" (not a disagreement, not corrected, ticket not crossed out); and both passes offer a total equal to end minus start. The ticket records `totalFromMath`, so the reviewer and the audit can see the total came from this rule.

**Why it is acceptable.** The total is the one field that can be checked against two others. Two independent guesses that agree with two certain times are stronger evidence than many accepted readings.

**What could go wrong.** If a shift leader wrote a wrong total, and both readings misread it as exactly the "right" one, the wrong total would be silently corrected to match the times. Hours would then follow the times, not what was written. This is unlikely but possible.

**Re-check before go-live.** In the Phase 0 set, count how often this rule fires and whether any total it accepted differs from the truth. If any does, remove the rule.

## D31 · T0.6 · How the Phase 0 runner grades

- **The dangerous case** is a wrong value with no flag on its own box. A flag on the whole ticket (blurry scan, missing markers) does not count, because a reviewer cannot be expected to recheck every box of a blurry ticket. The one exception is the times: "the times do not add up" or "hours out of range" sends the reviewer to start, end and total together, so it covers all three.
- **A missed crossed-out ticket** counts against the G0 gate, like a wrong date or time, because its hours would be paid.
- **What the reviewer finds filled in** is the guess, or the value when no reading was in doubt (for example a corrected box). A box where the two readings disagreed, and no guess is agreed, counts as "no guess", even though one reading's value is kept.
- **A failed reading** counts as "no guess" in all six boxes, because a person types the whole ticket.
- **Comparison is by meaning**, using the same rules the system uses: 8:30 is 08:30, 10/11/2026 is 10/11/26, and names and workplaces are normalised.
- **A misspelt workplace given its list name is right** (found on Liam's first real run, shown here with an invented place: written "בית שושנם", accepted as the list's "בית שושנים"). It counts as right only when the writing resembles that entry and no other one; turning a misspelling into the proper name is what the list is for.
- **The whole folder is one batch** for the "names from the same batch" step (D28), like one upload.
- **Spending.** Without `--yes` the runner only checks the files and shows the estimated cost. With it, the runner stops starting new tickets at 1.5 times the estimate.
- **Excel.** The truth file must be saved as "CSV UTF-8"; anything else is refused instead of garbling Hebrew. Seconds that Excel adds to times (08:30:00) are dropped. Output files start with the UTF-8 marker Excel needs, and text that looks like a formula is escaped.

## D32 · Ticket · Narrower slip, smaller markers, 15 workplace boxes (Liam)

Liam looked at the printed ticket and asked for these changes:

- **Narrower slip.** Three quarters of A4's width (157.5 × 74.25 mm), still four per page, against the left edge; the 52 mm strip on the right is cut off. This replaces the slip size in D18.
- **6 mm markers** (were 8 mm), about 44% less black ink. Not smaller: the marker search ignores any mark under a third of the largest dark mark, and a fully inked character box (8 × 9 mm) must not push the markers out. 5 mm would need a change to the search.
- **15 workplace boxes** (were 18). To fit, character boxes are 8 mm wide (were 8.5 mm); height stays 9 mm.
- **Less padding.** Labels sit right beside the boxes instead of in a wide margin; the example strip is centred at the top; the three time groups are 6 mm apart (were about 12 mm).
- **Boxes keep 2 mm clear of the markers.** Found while testing: the scan's contrast stretch darkens the pale box lines, and a box 0.25 mm from a marker merged with it, so the marker was not found on tilted scans. A test now checks the clearance. The orientation check reads the new label column.
- **Still `v1`.** Only test tickets have been printed; old printouts no longer match and should be thrown away.

## D33 · Ticket · Two scan problems found while checking D32

Liam asked for the new ticket (D32) to be checked. All tests passed, but the tests only used empty tickets, so filled-in and corrected tickets were simulated too.

- **Filled-in tickets came out upside down.** The way up was decided by comparing the printed labels with the opposite side of the ticket. Dense handwriting there outweighed the labels, so every simulated filled ticket was turned 180°, with no warning. The cut-out boxes would then have shown the wrong fields. The way up now comes from the printed example strip (דנה, 08:30): turned 180° it would sit below the time boxes, where nothing is ever written. A test with heavy writing at four angles guards it.
- **A scribbled-out correction hid the markers.** Blacking out two boxes makes a solid patch four times a 6 mm marker's area, and the marker search ignored marks under a third of the largest. It now tries again without the one or two largest patches. The four markers must still match each other in size, so a scribble can never stand in for one. One covered marker is still flagged.
- **Old printouts are refused.** Scans of the previous layout raise `MARKERS_NOT_FOUND` instead of being cut up wrongly.

## D34 · Phase 0 · A realistic big test, read in batch mode (Liam)

- **Tickets are checked by a person when they are collected.** The product is not meant to accept anything a user uploads. So the big test (H0) uses realistic tickets: no fully crossed-out tickets, and everything scanned, no phone photos. The system still flags crossed-out tickets and still accepts photos, as a safety net, but they are not tested on purpose. Testing and checking stay as careful as before.
- **Names list.** For the big test, Liam brings the first names of the last six months' workers. Workers missing from it are normal and are not flagged.
- **Batch mode in the runner.** `pnpm poc --batch` sends each round of readings (passes A and B for every ticket, then pass C, then the second look at names) as one request to Anthropic's batch service, at half the price. Each round usually takes under an hour. The same prompts, answer format and checks are used, so results should match immediate mode. Stopping the program cancels a running batch. Built ahead of the user-facing speed choice in D26.

## D35 · Phase 0 · Opus at high effort; Sonnet and max effort rejected (Liam)

Measured on Liam's 12 real tickets in batch mode, then on the two hardest of them:

- **Sonnet 5.5 rejected.** It was as safe as Opus (nothing wrong accepted) but marked almost every box unsure: 66 of 72 boxes went to a person, against 25 with Opus. It also guessed names from the names list that were wrong. It costs a third as much, but the extra checking would cost far more than it saves. It is not offered as an option.
- **High effort is the default.** On the hardest ticket, three wrong time guesses at medium became three right guesses at high, for about 10% more (8.1 cents a ticket in batch mode, against 7.4). The setting is `EXTRACTOR_EFFORT`. Using high only for the third read was considered; nearly every ticket needs a third read because of names, so it would save almost nothing.
- **Max effort rejected.** On hard tickets it thought until it ran out of answer space (16,000 tokens) and returned nothing, at about five times the cost. Raising the limit would make each ticket cost dollars, and the ticket it failed on was not readable at high effort either.
- **Failed answers are counted in the cost.** The max test showed a cut-off answer reported as free. It is billed in full, so it now counts toward the report and the spending stop.
- **Measured on very few tickets.** The big test (H0) confirms the cost and the benefit.

## D36 · Phase 0 · The big test is copied from a prepared truth file, half in English (Liam)

- **Copied, not invented.** Claude writes the 100 tickets' contents as the truth file, and four people copy them onto real tickets. Typing in the true values afterwards from 100 handwritten tickets would itself introduce mistakes. Results are not split by writer: the goal is how well tickets are read, not who wrote them.
- **Half in English.** Liam learned that real tickets are about half English and half Hebrew, each ticket entirely in one language. The test has 48 English, 48 Hebrew and 4 mixed tickets, to check that a mixed one does not trip the system.
- **Two spellings of one place.** `workplaces.txt` lines may give a place in both languages: `Einav = עינב`. Both spellings are on the list; the place's name is the Hebrew one (the agency's Excel is in Hebrew). Grading counts an English reading of a place as that place.
- **What the mix contains.** Most names and places come from the real lists. 12 names and 8 places are not on them, 3 places are misspelt by one letter, and there are night shifts, wrong totals, corrected digits and empty totals. Every real place appears at least once. Places longer than the 15 boxes are written past the last box.
- **To watch in the results.** Many real place names are one or two letters apart (in the style of עינב and עינפ). The look-alike check (D25) sends those to a person even when written clearly; the test measures how often.

## D37 · T3.1 · The agency's Excel layout (Liam, Q2)

- **Grids, as the agency uses today.** One sheet per workplace: a row per worker, a column per day of the month, the hours in each cell, a total per worker and per day. One totals sheet with only the workplaces and their totals.
- **Never merge, still: one row per ticket** (Q3). No two tickets ever share a row; the agency copies totals by hand if it wants to. It can change later. (Replaced by D39: one row per confirmed name.)
- **English spelling of Hebrew names** comes from a names list with `Hebrew = English` lines. A name not on it gets a suggested spelling that a person confirms, so no spelling reaches the Excel unchecked.
- **Names in English letters**, as the agency writes them now.
- **Hours as decimals with two places (8.33).** Minutes stay whole numbers everywhere; only the display has two decimals. The cell keeps the exact value, so totals do not drift.
- *_Pay rates (such as *57 in a name) are left out*_ for now (Liam).
- **The details are settled when T3.1 is built.** Until then section 6.2 of the plan describes the old layout. (Replaced by D39: section 6.2 now has the agency's layout.)

## D38 · Phase 0 · G0 passed (2026-11-20)

The big test (H0) became 45 real tickets: 33 copied by Liam from the prepared truth file (D36), mostly in his handwriting with his own corrected digits, plus the 12 tickets of the first real test. The helpers could not take part, so it is smaller than the 100 planned. Liam scanned uncut A4 pages; for this test only, Claude cut them into single tickets outside the project and matched each ticket to its truth row by checking every box against the image. Read with Opus at high effort in batch mode.

- **Gate passed: 0 wrong values accepted in any box**, names and workplaces included. All 18 mistakes were flagged to a person.
- **Workload:** 183 of 270 boxes (68%) accepted on their own; 69 sent to a person with the right guess filled in; 18 to type or fix (about one every 2.5 tickets). 37 of 45 tickets needed a person for at least one box.
- **Names are most of the work:** 30 of 45 went to a person. Most of them were on the names list and had the right guess, but one read was unsure or a look-alike name exists on the list. 7 of the 10 wrong or missing guesses were names not on the list.
- **Worked as designed:** English place spellings and a misspelt one matched the right place (D36); shortened place names went to a person instead of being forced onto a list entry; the deliberately wrong total and 12 corrected digits were flagged; the total-from-times rule (D30) was used twice, right both times.
- **Cost: $6.51, 14.5 cents a ticket in batch mode**, against an estimate of 9 cents: 34 of 45 tickets needed the third read. The estimate in the runner is too low and is to be corrected from this measurement when costs are next shown to a user.
- **No spending stop in batch mode (Liam).** The stop cannot act in batch mode, since a whole round is sent before any cost is known, and the run went past it ($6.51 against $5.82). Liam: the agency pays per ticket at about the estimate; stopping a job halfway would leave half-read jobs. It is not fixed; the cost is bounded anyway, as each ticket gets at most four reads.
- **Limits:** 45 tickets, mostly one writer. Strong evidence, not proof; the pilot month (T4.4) is the real test. Next: Phase 1.

## D39 · Plan v3 · Months, the agency's Excel layout and workplace PDFs (Liam)

Liam learned how the agency really works: it updates its Excel through the month as tickets arrive (weekly, until about the 10th of the next month), changes it by hand for many reasons, and sends workplaces their tickets on request. After several options were weighed (updating the agency's own file, syncing by uploads, a grid in the website), Liam chose:

- **Months instead of jobs.** One per calendar month, open about six weeks. Uploads are not tied to a month: each ticket joins the month of its date. Several months can be open at once.
- **The system owns a strict Excel layout,** built from the agency's own file: one sheet per workplace (a row per worker, days 1–31, totals) and a totals sheet. It only grows by a worker row or a workplace sheet. A fresh, complete file can be downloaded any time; the user never uploads an Excel. After the final download the file is the user's to change. His own notes live in a separate file the system ignores.
- **No grid in the website.** The site uploads, reviews, answers duplicate questions and lists tickets with **Remove**. Liam: recreating Excel in the site is not wanted.
- **Hours change only through tickets.** A correction is a new ticket; the duplicate question offers **Replace the old one**, **Keep both** or **Ignore the new one**. No hours without a ticket, so the Excel and the tickets sent to workplaces always agree.
- **Rows per worker, by person-confirmed name.** Every ticket gets a confirmed name in English letters; the same confirmed name at the same workplace shares a row. This replaces "never merge people" (principle 3) and Q3's "one row per ticket": the system still never decides by itself that two differently written names are one person, and the same name on the same day always asks. Two workers with one name are told apart by the person confirming. The remaining risk (two same-named workers never on the same day) is the same as in today's manual Excel.
- **Workplace PDFs:** one per workplace with all its tickets of the month, downloadable any time; sent by email and WhatsApp.
- **The lists carry on between months** (5.4): a new month copies the latest month's workplace and names lists, and confirmed names are added. They are deleted with their month. (Replaced by D42: one shared set of lists.) They only help reading and suggest spellings, and never put a worker or workplace in the Excel: rows come only from that month's tickets (Liam).
- **Dropped:** Excel import (old 6.3, T3.2), locking a job, the hidden `_meta` sheet, spending caps (D38).
- **Resources:** about 900 tickets a month; each page is kept as one image and the uploaded file is deleted once split; downloads are built on request and never stored.

## D40 · T1.1 · Database setup choices

- **Prisma 7.** The current version runs without its old query engine: the client is generated as plain TypeScript into `apps/api/src/generated/` (not committed; `pnpm install` generates it) and talks to Postgres through the `pg` driver. Settings live in `apps/api/prisma.config.ts`, which reads the repository's one `.env`.
- **MinIO from Chainguard.** MinIO stopped publishing free Docker images in 2025, so the local file storage uses Chainguard's free build of the same MinIO server, pinned by its exact digest. Only local development uses it; production uses AWS S3 (section 12), so nothing in the product depends on it.
- **The first admin is typed in, not written down.** `pnpm seed:admin` asks for the email and password (the password is not shown) and refuses a short password, an invalid email or an email already in use. No account details are in the code or the repository.
- **Flag codes are text in the database,** checked against the one list in `@tally/shared`, so the list of codes is not kept in two places.
- **A patched dependency.** Prisma's command-line settings loader pins `effect` 3.20.0, which has a published high-severity bug (a slow regular expression). It is overridden to the fixed 3.22.4; Prisma was re-tested with it. Remove the override when Prisma updates.
- **Database tests use their own empty schema** each run and drop it afterwards. Without a database they are skipped locally, and in CI a missing database fails the run instead of skipping.

## D41 · T1.2 · Logging in, kept to the standard and no further (Liam)

- **No two-step codes for now.** Liam: the app is for the owner, on one computer; it should meet industry standards without going overboard. The `totpSecret` column was removed. They can be added later if more people or computers use it.
- **Invites are links the admin sends himself.** The plan has no email sending, so creating an invite shows a link; it works once, for 7 days, and a new invite for the same email replaces the old link. The token is in the link's `#` part, so it never reaches server or proxy logs.
- **What is in place:** passwords hashed with argon2id; a wrong email and a wrong password get the same answer and take about as long; 10 wrong passwords lock the account for 15 minutes; 50 failed logins from one IP address in 15 minutes refuse that address; sessions are long random keys stored only as hashes, in an HttpOnly, Secure, SameSite=Lax cookie, ended after 12 idle hours, on logout, or when the account is disabled; a double-submit CSRF check on every change made while logged in; every route declares who may use it, and a route that does not is refused.
- **Accepted limits:** after 10 tries an attacker can tell that an account is locked, so that the email exists. (Updated by D58: login and invite acceptance now accept only JSON, which a form on another site cannot send, and the API trusts the production proxy for the caller's address.)
- **There is always one active admin:** the last one cannot be disabled or made a reviewer.
- **Logins are not written to the audit trail.** Those entries would belong to no month, so they would pile up forever against the principle of keeping data for the shortest time. Changes to accounts (invites, accepted invites, role and disable changes) are audited.
- **Liam's check moves to T2.1,** where there is a login page to try it on.

## D42 · T1.3 · Uploads, months and the shared lists (lists: Liam)

- **One shared set of lists (Liam).** The plan gave each month its own copy of the workplace and names lists. But the lists are needed while a ticket is read, and its month is known only once its date is read, so they cannot belong to a month. There is now one workplace list and one names list, used by every month, and deleted only when no month is open. For the user it works the same.
- **The lists are pasted,** one entry per line. `A = B`, or two columns copied from Excel (which arrive separated by a tab), gives one entry's two spellings. A workplace is named by its Hebrew spelling (D36), a worker by the English one; a name on several lines is kept once. Up to 2000 entries of 200 characters. Replacing a list is audited with the number of entries only, since the audit trail outlives the lists.
- **Files are checked when the upload is confirmed,** not later in the background, so the upload screen can say at once what is wrong: not a PDF, JPEG or PNG (judged by content), over 50 MB, over 300 pages, damaged, or already uploaded. A refused or duplicate file is deleted at once. A duplicate's message names the first file and the day it came.
- **The upload's id is the random part of its upload key,** so a file confirmed twice (say, after a lost answer) gets the same answer, not a "duplicate".
- **Jobs are queued in the same transaction** as the upload or ticket they are about (pg-boss's Prisma adapter), so neither exists without the other.
- **Page images.** PDF pages are rendered one at a time, at 200 dpi as in the Phase 0 tests, as colour JPEGs; photos are turned the right way up and re-saved without their camera details. The greyscale copy the reader needs is not stored: it takes milliseconds to make again each time, and saves one file per ticket. The `s3KeyNormalised` column was removed.
- **Storage keys** are `uploads/<random UUID>` and `pages/<upload id>/<page>.jpg`: built from random UUIDs, with no names in them. Fixed page keys mean a split that is retried after a crash overwrites its pages instead of leaving stray files.
- **For the production bucket (Phase 4):** a rule that deletes files under `uploads/` after 2 days, which removes uploads that were never confirmed or that a crash left behind, and a CORS rule so the browser can upload. A signed upload link cannot limit the file's size, so the size is checked on confirmation.
- **One reading job per ticket** is queued when the ticket is created. T1.4 may group them for batch mode (D26) and the second look at names (6a).
- **The month summary's rows** (section 8) come in T1.5, when tickets have confirmed names and workplaces.
- **New libraries:** pg-boss 12.38.1 and the AWS SDK 3.1162.0 (both in the plan), pinned to releases about two weeks old. The tests use their own storage bucket and queue tables; CI starts MinIO as a step, because the image needs its `server` arguments.

## D43 · T1.4 · The reading worker (speed and quality: Liam)

- **Batch is the default speed; there is no reading-quality choice (Liam).** Batch costs about half and tickets wait for review anyway. The cheaper model was rejected in D35, so only one quality is left and the choice is dropped from the upload screen. The speed is chosen when an upload is confirmed and kept on the upload.
- **One reading job per upload,** queued when splitting ends. The second look at names (6a) needs every ticket of the upload read first, and batch mode sends each round of the whole upload as one batch. Uploads are read side by side (4 at once), and inside an upload read straight away, 4 tickets at once.
- **Every answer is kept as it arrives** (`Reading`: the whole validated answer of one pass, with the lists it was given and its token counts). A job restarted after a crash reuses the kept answers, so no reading is paid for twice, and saved tickets are skipped. This replaces `FieldExtraction`, which kept one row per field and lost the crossed-out and overwritten marks and the list matches.
- **Retries.** A failed reading is tried again, 5 attempts in all, waiting 2, 4, 8 and 16 seconds; an unusable answer counts as a failed attempt. A refused API key is not retried: it stops the job, which pg-boss retries later. Jobs are tried 5 times in all.
- **Long jobs.** A reading job may run for hours in batch mode. It sends a heartbeat, so if the worker dies its job is taken up again within a minute. Known limit: a batch still running at Anthropic when the worker dies is not picked up; its round is sent again, so that one round is paid twice. Rare (a crash during a batch), and recorded rather than built around.
- **Month (6c).** A ticket joins the month of its date only when nothing at all is flagged on the date, including a date in the future or more than 45 days old: those wait outside any month until a person confirms the date. A date in a closed month raises `MONTH_CLOSED`, and the ticket stays outside any month.
- **The workplace as read is kept,** except that a list spelling ("Einav") is stored as its place's Hebrew name (D36), so both spellings of one place group together in T1.5.
- **D30 is stored** on the ticket (`totalFromMath`), so the review screen can show that the total was accepted because the times confirm it.
- **A page that cannot be split does not stop the others** (principle 4, from the code review). It is retried with the job; on the last attempt the rest of the file is read and the page is recorded on the upload (`failedPages`), for the progress screen (T1.6) to show.
- **`EXTRACTOR` must be set** to `anthropic` or `fake`: the worker never falls back to the fake reader by itself, which would "read" real tickets. The fake reader gives every ticket the same prepared clean answer, for local runs without a key.

## D44 · Review · Fixes from three independent reviews (Liam asked for them)

At Liam's request, three reviewers checked everything built so far: the API, the reading rules, and the documents against the code. Each finding was checked again before fixing.

- **A clearly read name is never replaced by a list entry.** The list used to settle a name whenever the writing resembled an entry, so two clear readings of "Dina" became the list's "Dana" with no flag. The list now settles a name only when the readings were unsure of it, or read it exactly as the entry; otherwise a person decides (`MATCH_AMBIGUOUS`, with the entry suggested). Workplaces keep D25/D36: a misspelt place still matches its list entry. This can only send more names to a person.
- **Same name, same place, same day always asks** (5.2, D39), whatever the times. The rule still followed D11 and asked only when the shifts overlapped, so two non-overlapping shifts would have been added together silently.
- **The third read can raise a doubt, never clear one** (D27): its "crossed out" and "overwritten" marks now count, and a third read seeing another total stops the D30 shortcut.
- **Smaller rule fixes:** every invisible formatting character is removed (soft hyphens, the Arabic letter mark); a date or time box with only a dash is empty, as 4.1 says; the checks refuse a malformed "today" instead of silently skipping the date checks.
- **The CSRF cookie lives as long as the login**, and `/auth/me` gives a lost one back. Before, closing and reopening the browser made every change fail until the session expired.
- **Less kept:** failed logins are deleted after a day on every login, not only on the next failure; used and expired invites are deleted; the invite audit entry keeps the role, not the email.
- **Two admins cannot disable each other at once:** that change now runs in a serializable transaction.
- **A pasted list is at most 40,000 characters,** which fits the API's 100 KB request limit even in Hebrew.
- **Real names out of the repository:** three first names from Liam's test scans, which are on the agency's names list, were replaced in tests and documents. The reading instructions in use (prompts v3) still use one of them as an example; prompt files are never edited once used, so it goes in the next prompt version. Earlier versions of the files keep them in the project history.
- **Documents brought in line:** removed `totpSecret` from section 7 and added the login-limit fields; old decisions now say what replaced them; `pnpm dev` is marked as arriving in T2.1, the first task with a screen; CI now also builds the web app (section 12). The prompts in use are v3 (pass C added, D27).

## D45 · T1.5 · Workplaces, names and duplicates (Liam: the three answers)

- **"Same place" is remembered (Liam, 1A).** Workplace groups belong to one month, so the answer would otherwise be asked again next month. A "same place" answer adds the other spelling to the workplace list, the way confirmed names join the names list.
- **Names in block letters are shown as "Kwame" (Liam, 2A):** a capital first letter and the rest small, also after a hyphen ("Mary-Ann"). Rows compare names ignoring capitals and spaces.
- **No invented English spelling (Liam, 3A).** A clear Hebrew name gets its English spelling only from a `Hebrew = English` line of the names list; otherwise `NAME_NOT_CONFIRMED`, and a person picks one of the names already used at that workplace this month or on the list, or types it. Asking the reader for a spelling would change the reading instructions that passed G0.
- **Every confirmed name joins the names list,** including English names read clearly (5.4).
- **When the questions are asked.** After an upload is read, its months are organised: tickets are grouped by workplace (a workplace still in doubt waits for a person), then `WORKPLACE_SIMILAR` and `POSSIBLE_DUPLICATE` are raised once per pair. Only one organiser runs for a month at a time. Answering a question organises the month again, since a merge can bring two tickets of one name together.
- **A question sends a verified ticket back to a person,** and it returns to verified once its questions are answered. A ticket that was never verified stays for the person to confirm (T1.6).
- **Duplicates:** "replace" excludes the older ticket ("replaced", pointing at the new one); "ignore" excludes the newer one ("duplicate"); "keep both" keeps both. "Older" is the ticket created first.
- **The month summary's rows:** each workplace with one row per confirmed name and the tickets in it; tickets without a confirmed name are listed apart; removed tickets are not shown.
- **From the review of T1.5:** answering a question takes the same month lock as organising, so a ticket cannot join a group while it is merged; merging follows earlier merges to the group they ended in; "same place" needs the person to choose the name kept; a removed ticket cannot replace or be replaced, and the other duplicate questions about it close; a Hebrew spelling two workers share on the names list is always asked; every clear name left without an English spelling is asked (no row otherwise); a name written in mixed case ("McDonald") is kept as written; a spelling already on the list for some place is not added to another; organising a month that is being deleted does nothing; a big month gets two minutes to organise.

## D46 · T1.6 · Reviewing tickets

- **Removing a ticket needs no reason (Liam).** The person presses "remove"; the ticket is kept as removed, with who did it, and leaves the Excel and the workplace PDF. Its questions close, and so do the duplicate questions other tickets had about it.
- **"I checked the paper" only where the paper can really say it.** A save may confirm as written: start and end not matching the total, unusual hours, a date more than 45 days old, unusual characters in the name as written, and a crossed-out ticket. It cannot confirm an empty box, a time or date that does not exist, or a date in the future: those are settled only by a new value. A confirmation is for the values of that save only: a later save with other values checks them again from scratch. Only a warning the person was shown can be confirmed: if new values raise a new one, the save is refused and the person confirms it with the next save.
- **Every save runs the rule checks again** on the saved values. Doubts about the reading (disagreeing readings, unclear boxes, overwritten marks, a blurry scan, a reading that failed) are settled by the save, recorded as "changed" or "confirmed". A crossed-out ticket stays open until it is confirmed or removed.
- **A save does not mark a ticket verified straight away when it may raise a question.** When the name, workplace, date or month changes, the ticket's open questions are dropped and the month is organised again; the ticket turns verified only once the organiser has found nothing new to ask. So does a ticket in a month that is not grouped yet (its workplace was in doubt). The same applies to a question about a place whose tickets have all moved away: it is dropped.
- **Reading a ticket again** sets everything the reader sets again, including the English name, and pays for new readings (it does not reuse the kept answers). It is read straight away, whatever the upload's speed. Its open questions, and other tickets' open duplicate questions about it, are dropped and asked again if still needed. Questions already answered stay as they were answered, except "keep both": that answer is dropped when a save changes the ticket's values or name, or the ticket is read again, so the pair is asked again (flags more; the audit trail keeps the old answer). It is refused while any ticket of the same upload is still being read; try again when that finishes.
- **Every reading counts as a change to the ticket.** A review screen opened before a ticket was read again cannot save over the new reading: the save is refused and the person reloads.
- **The audit trail keeps no ticket values outside a month.** A ticket with no month yet (no date, or a closed month) has its audit entries kept with no names, times or dates, only which boxes changed, since nothing would delete them at a month's close. Inside a month, entries keep the values before and after, and are deleted with the month.

## D47 · T2.1 · The app shell and `pnpm dev`

- **How the API runs locally.** Node cannot strip NestJS decorators, so the API is compiled by `tsc` (`apps/api/tsconfig.build.json`, into `apps/api/dist`, which git ignores) and Node runs the result; `@tally/shared` is still run from its source with Node's type stripping (D7). `pnpm dev` builds once, then runs side by side: the compiler in watch mode, the API, the worker and the web app, each restarting when its files change. The worker is the same build with `MODE=worker`, set from `apps/api/worker.env` so it works the same on Windows. No new tool (tsx, concurrently, cross-env). CI also runs that build, so it cannot break unnoticed.
- **The web app talks to `/api` on its own address.** In development Vite passes `/api` to the API on port 3000; in production Caddy will (T4.3). Cookies then just work and no CORS is needed. The session cookie is `Secure`: Chrome, Edge and Firefox accept that on `http://localhost`, Safari does not, so the local checks use Chrome or Edge.
- **Libraries:** React Router 7.18.5, TanStack Query 5.107.1, MUI 9.5.0 (with Emotion 11.14.0 / 11.14.1) and, for tests, jsdom 29.1.1, pinned to releases at least two weeks old. React Router 8 and jsdom 30 or later need Node 22.22, newer than the Node 22.12 the repository allows, so the last versions that run on it were taken. The default MUI look is kept: greys and one blue. Tests drive the pages with React and jsdom alone; Testing Library is not added.
- **React Hook Form waits for T2.3.** The plan names it; the two small forms here (login, invite) do not need it, and the review form will.
- **The login.** A page without a session sends the person to log in and back to that page afterwards, but only to a page of this site, never to another site named in the link. When a session ends while the app is open (12 hours idle), the next refused request sends the person to log in with "You were logged out. Please log in again."; a first visit shows no such notice. An empty email or password is refused before anything is sent, with a plain message (now also on the server). Wrong passwords and the lockout show the server's message as it is.
- **The invite link's token** is read from the part after `#`, which never reaches the server's logs, and is then removed from the address bar.
- **The ticket template download is built now** (Liam): `GET /api/templates/v1/pdf` gives logged-in users the blank printable ticket, and the Ticket template page has a Download button. No other task built it. It is a plain link: if the session has ended, the click shows the server's short "Please log in." reply instead of a page; acceptable for now, revisit in T4.3.
- **`pnpm dev` and type errors.** The first build must pass, so a type error in the API stops `pnpm dev` from starting at all; fix it and start again. Do not set `MODE` in your own terminal: it beats `worker.env`, and both processes would run in the same mode.
- **For T4.3:** MUI adds its styles with `<style>` tags, which a strict Content Security Policy blocks. (Replaced by D58: the policy allows inline styles only, `style-src 'self' 'unsafe-inline'`, instead of a nonce.)

## D48 · T2.2 · Home, the month page and uploading (price and Remove: Liam, Q4 and Q5)

- **Each file is uploaded and confirmed on its own,** 3 at a time. Its upload link is asked for just before it is used, so it never outlives its 5 minutes, and the file is confirmed as soon as it has arrived, so the screen can say at once "Uploaded: 12 pages" or why it was refused. The server already makes one upload per file however many are confirmed together, so nothing is lost by confirming them one by one.
- **Retry starts from the step that failed.** A file that did not reach storage gets a new link; a file whose confirmation was lost is confirmed again with the same key, which is safe (D42). If a confirmation tried again finds the file never arrived, the file is sent again by itself, once. An upload with no progress for a minute is stopped and shown as failed, so it cannot hold one of the 3 places forever.
- **The browser only checks the size** (50 MB) before sending. The file's type is judged by the server from its content, as before; the file picker only suggests PDF, JPEG and PNG.
- **The server is the only record of what arrived.** Nothing is kept in the browser. After the tab is closed mid-upload, Home shows the uploads that arrived; adding the same files again is the way to finish, and the ones already there come back as "already uploaded" and are not read twice. Leaving the page while files are uploading asks first, and leaving stops them: nothing more is sent or confirmed. Logging out asks too, since the login page now does the logging out. If the files finish while the question is open, the page leaves by itself.
- **Speed is chosen before files are added** and cannot change while they upload. Beside each speed is the estimated price per ticket (Liam, Q4): about 15 cents for Batch (measured, D38) and about 30 cents for Now (not yet measured); after each file, its estimate, and a running total for the page. The numbers are kept in one place in the upload page.
- **Live progress.** The uploads are asked for every 3 seconds while one is splitting or has tickets being read, and the questions stop when nothing is. Home and the month page keep asking for their counts for 2 minutes more, while the month is sorted into workplaces (D45); this covers only an upload the open page saw finish, so a page opened just after one finished shows counts that may still change (reload to see them). An upload with nothing new for 26 hours (batch mode takes at most 24) is shown as "Reading this upload stopped. Tell your admin." and is not asked about again. "Nothing new" counts from the upload's last change or, if later, its newest ticket waiting to be read, so a ticket of an old upload sent to be read again is not taken for a stuck upload (`GET /progress` now gives this time as `activeAt`).
- **Tickets not sorted into a workplace yet** are counted on the month page in the browser: the month's tickets, without removed ones, minus those listed by workplace. Workplaces with no tickets are not shown.
- **Remove and search on the month page wait for T2.3** (Liam, Q5): removing needs the ticket's version, which the review screen loads anyway.
- **Dates and Hebrew.** Shift dates are shown as DD/MM/YY for the day stored, whatever the browser's time zone. File names, names and workplaces are shown in their own right-to-left-aware spans, so Hebrew reads correctly inside an English line.
- **Local storage bucket.** The compose file has a one-off `minio-setup` service, with the same MinIO image, that creates the `tally` bucket and stops; nothing created it before. The browser uploads to MinIO directly, which MinIO allows from any origin by default; production needs the CORS rule of D42.
- **Known limit, not fixed here.** Photos arrive one ticket per file, so 30 photos are 30 uploads: the same-batch name comparison (6a, D28) never applies to them, and in batch mode they are read 4 uploads at a time. Liam offered to allow PDFs only if photos caused trouble (2026-11-21). Photos stay allowed, because a photographed ticket still gets every check except the same-batch name comparison.
- **For later:** the web app keeps its own copy of the API's answer types, which could drift from the API; T4.3's Content Security Policy must allow uploads to the storage address.

## D49 · T2.3 · The review screen (Enter and name picks: Liam, Q6 and Q7)

- **The image is the straightened slip.** Nothing straightened is stored (D42), so `GET /tickets/:id/slip` makes it again from the page scan on each request, the way the reader prepares it, without the field crops (about 0.3–0.5 s for a 200 dpi page). It is sent with `Cache-Control: private, no-store`. The template's field map then lines up with the image, so the flagged boxes are outlined and the focused one is outlined strongly. Without corner markers the slip is a 404, and the screen shows the whole scan with no outlines; "Show the whole scan" (or W) switches to it at any time. The review screen uses the whole width, the scan taking three fifths of it and up to 70% of the screen's height, so handwriting is readable. The viewer zooms, pans and turns with no library: buttons, the mouse wheel and dragging, or the keys + − arrows R 0 while it has the focus.
- **What a box starts with.** The reader's guess (D24) only while that box still has an open doubt about its reading (unreadable, disputed, or two list entries); otherwise the stored value. A disputed box with no agreed guess starts empty, because filling in the stored reading would quietly pick one of the two (D31). A time or date that does not exist starts as written. A saved guess never comes back once its doubt is settled.
- **Enter walks, then saves (Liam, Q6).** Enter in a flagged box moves to the next flagged box not yet visited, and saves once every one has been visited; focusing a box counts. With nothing flagged, Enter saves. A held-down Enter, Enter while typing with an input method, and Enter while saving do nothing. A ticket typed in by hand counts every box as flagged. In the name list, Enter on a highlighted name picks it; Enter with nothing highlighted keeps what was typed.
- **Tab never traps.** Tab and Shift+Tab move between the flagged boxes and their checkboxes only when the focus is on one; from the last, Tab goes to **Confirm and next**, then on as usual (Skip, Reprocess, Remove). Dialogs and the open name list keep their own Tab.
- **"The paper really says this".** A checkbox under each warning that can be confirmed as written (D46). Changing a box the warning is about unticks and disables it, so the save checks the new values from scratch. Changing the first name clears the English name unless the person typed one, so the name is confirmed again. An empty English name is sent as "not confirmed yet".
- **Names (Liam, Q7).** One type-ahead list: the names used at this workplace this month first, then the names list; any other name can be typed. D28's one-click name buttons are decided against.
- **After a save.** The server answers only after the month is sorted again, so its answer is final: a verified ticket goes on to the next one; one that still needs something stays, with "Saved. This ticket still needs: …", and a new duplicate question takes the focus. A ticket whose only question is "is this the same place" goes on too: that is answered on the Workplaces page (T2.4). Refusals are shown as the server words them; "Someone else changed this ticket" has **Reload**. The form starts again only when the ticket or its version changes, so answering a question does not wipe what was typed.
- **Duplicates.** Both tickets side by side, the one scanned first on the left (the server's order: created, page, id), and three equal buttons that say what each removes. None is chosen or focused; the focus goes to the question.
- **Remove and Reprocess ask first,** with the focus on Cancel. Reading again warns that what was typed is lost and that it costs money. Both go on to the next ticket.
- **The queue lives in the browser.** It is the server's list, needing review first, then typed in by hand, oldest first, for the month and flag chosen ("Only tickets with"). Skipped tickets are remembered until the screen is left; "Nothing left to review" offers them again. Home has **Review next**; the month page has **Review next** for that month, a search by name, workplace or date, and **Open** and **Remove** on each ticket. The month summary now gives each ticket's version, which removing needs.
- **The browser test.** `pnpm e2e` builds the API and the web app, seeds three fixture tickets (disputed, crossed out, unreadable) through the real API and worker with the fake reader, then a Playwright browser reviews them with the keyboard only: it corrects the first, removes the second, types in the third, and answers the duplicate question that raises. It uses its own database `tally_e2e` and bucket `tally-e2e`, never the dev database, wiped at each run, with its own ports (API 3100, web 4173). The fixtures' dates are moved to yesterday in Israel, so no date check fires on any day. The seed is a Vitest file (Vitest loads NestJS, D47) that runs only through its own Vitest config, which sets the flag it needs; `pnpm test` and a plain `vitest run` skip it. CI runs it in the same job after the build.
- **From the check with 20 real tickets** (all verified, no wrong value accepted):
  - **Enter on the only flagged box did nothing** in `pnpm dev`. React's development mode runs the form's start-up twice, and the second run forgot that the box had been visited. The box the form starts on is now marked visited directly, and the screen's tests run the way `pnpm dev` does.
  - **A Hebrew name was taken as the English name.** A names list line with no English spelling ("יעל" alone) is named in Hebrew, and the reader gave that name to every ticket written the same way, with no question; with `REVIEW_EVERYTHING=false` such a ticket would have been verified with a Hebrew name in the Excel. Such a line now only helps reading: the name is asked (`NAME_NOT_CONFIRMED`), as for a name not on the list (5.2, D45). The review form never fills in a name for the Excel that has Hebrew letters.
  - **Comment lines in a pasted list are skipped:** a line starting with `#` is a comment, as it already was for `names.txt` and `workplaces.txt` in the Phase 0 runner, which now uses the same rule.
- **Libraries:** React Hook Form 7.91.0 (no schema resolver: the English name is checked with the shared schema directly) and Playwright 1.65.0, for the browser test only.
- **The 20-real-ticket check was run by an agent (Liam, 2026-11-22).** Liam is not worried about review time ("even an hour is a big improvement"), so an agent reviewed 20 real Phase 0 tickets on the screen, read once by the real model in Batch (about $2.75, 13.7 cents a ticket; 13 of 20 needed a third read). Against `truth.csv`: 0 of 120 values accepted wrong, 28 flagged (25 with the right guess), all 20 verified with the right values. The run found the three problems above. Its times (5–13 s a ticket) are a script's, not a person's.

## D50 · T2.4 · Workplaces and lists (lists on the month page, "Are you sure?": Liam, Q8 and Q9)

- **A bug from T1.5, fixed: a question about one place.** After a chain of merges (b joined a, then a joined c), the question "b or c?" stayed open although both were now one place: it would have read "Is X the same place as X?", and its tickets never turned verified. An answer now settles every open question about the same two places as they are after earlier merges: once b joined a, "b or c" and "a or c" are one question with one answer. Organising a month also drops any such question already stored. It acts only on a person's merges; the system still never decides two places are one.
- **Contradictory answers:** if b and c were called different places and a person then merged both into a, the merge wins. The other way round, an earlier "different place" can be asked again as a new pair after a later merge (b and c were different; once b joins a, "a or c" may be asked): it flags more, by design.
- **An answer is all or nothing.** The questions a merge raises (two tickets of one name and day now in one place, or another similar place) are asked in the same transaction as the answer, before any ticket turns verified again; if anything fails, nothing of the answer is kept.
- **The audit records the places really kept and merged** (their ids and names after earlier merges), beside the ids stored in the question.
- **The workplace list after a merge:** the entry that already holds one of the two names gets the other; a new entry is named by its Hebrew spelling (D36), the way a pasted list names it, so editing the list later does not swap names.
- **The Workplaces page** shows each open month's questions as cards, one per pair of places: "Is A the same place as B?", each side with its tickets, how it was written on them, and "See a ticket" (the last two were not asked for, but are cheap and help decide). Three equal buttons, none chosen or focused: "Same place, keep the name A", "Same place, keep the name B" (the person chooses the name, 5.3) and "Different place". "Same place" asks "Are you sure? This cannot be undone." with the focus on Cancel (Liam, Q9); "Different place" is one click. Below the cards, the month's workplaces with their spellings and counts. After an answer, or a refusal, the month and the review counts are asked for again, and the focus goes to the month's next question, or to "No workplace questions to answer." A refusal offers **Reload**. The answer buttons keep the place's name as written (no capitals, the name never split over two lines).
- **No undo.** A merge cannot be split again, and nothing renames a place outside a merge; section 5.3 asks for neither.
- **The review screen no longer names the two places** in its "same place" message, since the names stored with the question can be out of date after a merge; it links to the Workplaces page instead.
- **The lists are on each month page (Liam, Q8),** under "Lists that help reading", as section 9 says: the same two shared lists on every month, no page of their own. Each is shown as the text it would be pasted as (`name = other spelling`), so it is edited rather than typed again. Before anything is sent, the browser reads the text with the same rules as the server and says what would change ("312 entries (was 300): 15 new, 3 no longer on the list, 2 other spellings removed"), or what is wrong with a line. Replacing asks first, with the focus on Cancel, and says that tickets already read are not read again; for the names list, that names added from confirmed tickets and missing from the text are removed. An empty list is allowed.
- **Pasting only, no file upload.** Section 5.4 and D42 say the lists are pasted; a .txt picker was left out.
- **A list replaced while a "same place" adds a spelling** no longer loses the spelling: both take one lock, as the names list already did for confirmed names.
- **The month summary now gives** each workplace's spellings and the open workplace questions (`questions`).

## D51 · T2.5 · Admin: accounts and invites (no pending-invites list: Liam, Q10)

- **The Admin page** lists every account (email, role, Active or Disabled) and has "Invite someone" (email and role, Reviewer chosen by default). The API was already built in T1.2; this task adds the page and a few tests.
- **No list of pending invites (Liam, Q10).** Section 8 asks for none. Inviting the same email again gives a new link and the old one stops working, so a lost link is fixed by inviting again.
- **The link is shown once,** in a read-only field with **Copy**, and never stored, logged or put in an address on the admin's side. The page says: "Send this link to {email}. It works once, until {date}. Whoever opens it first gets the account, so do not open it yourself. It will not be shown again. Any earlier link for this email no longer works." The date is in Israel time. Opening the link in the admin's own browser would log the admin out and into the new account, hence the warning. Copy says "Copied." or "Could not copy. Select the link and copy it yourself.", so it never fails silently.
- **No email sending, removing accounts or cancelling invites:** the plan asks for none. Disabling is how someone leaves; it logs them out at once.
- **Asking first.** Disable, Make admin and Make reviewer ask, with the focus on Cancel, and say what happens ("They see the Admin page the next time they open the site", "They will no longer see the Admin page"). Enable is one click: it only gives back access that can be taken away again at once. Enabling also clears a wrong-password lock. The buttons are disabled while a change or an invite is being sent.
- **"Not yourself" is on the page only.** Your own row has no buttons ("This is you."), but the API does not refuse a change to your own account. The safety property is that there is always one active admin, and the server enforces that for every change (one transaction, serializable, so two admins cannot disable each other at once). Changing your own role when another admin exists is harmless and can be undone by that admin; a server rule would add code without protecting anything more.
- **Refusals are shown as the server words them.** An email that already has an account now says "This email already has an account. If it is disabled, enable it in the list above." A 403 (the admin was made a reviewer meanwhile) asks again who is logged in, so the menu drops the Admin link.
- **The browser test** (`pnpm e2e`, admin.e2e.ts): the seeded admin invites a new reviewer (a new email each run), reads the link from the page (headless browsers have no clipboard), logs out, sets a password through the link and lands on Home with no Admin link. The test API gets `APP_URL=http://localhost:4173`, so links point at the web app under test.
- **For production (T4.3):** `APP_URL` must be the site's real address, or invite links point at the wrong place.

## D52 · Phase 2 gate · The lists before the first month (Liam)

- **Found preparing the Phase 2 gate:** the lists were only on a month page (D50, Q8), but no month exists until the first tickets are read, so an agency could not enter its names and workplaces before its first upload, and the first reading went without them.
- **The fix, the smallest one:** while no month is open, the Workplaces page shows the same "Lists that help reading" section (it otherwise links to the month page's section, as before). Home with no months says "Before the first upload, set up the lists that help reading on the Workplaces page." The month page stays the main place for the lists (Q8 unchanged).

## D53 · Phase 2 gate · Passed: 45 real tickets from upload to zero open tickets in the browser

- **The run (2026-11-23).** The Phase 0 set (45 real tickets in two PDFs, one upload, Batch) was read once on a separate gate database: 125 reads, 37 minutes, $6.55 (2.56 M tokens in, 0.14 M out). Then the app was restarted with the fake reader, so nothing clicked during the review could spend money.
- **Reading, before anyone reviewed (270 values):** 169 accepted and right, 76 flagged with a right guess, 22 flagged to type. **No wrong value was accepted unflagged.** Three values a script counted as wrong were the workplace list's Hebrew name for the place the truth file wrote in English (one of them a typo in the truth file).
- **The review, browser only:** Liam reviewed 10 tickets; at his request, an agent reviewed the other 35 through the same screens with Playwright. Every workplace question was answered by Liam. End state: 45 of 45 verified, 0 open flags, all in one month.
- **The result:** 268 of 270 stored values match the truth file, and Liam's 10 tickets match exactly. The two left over follow from Liam's answer that two places the truth file lists apart are one place; his knowledge is taken over the file. The gate's definition ("one person") was met in spirit: the screens alone took every ticket to verified.
- **Found and fixed before T3.1:** a workplace a person types as a list entry's other spelling (the English spelling of a Hebrew entry) starts a group of its own instead of joining that entry's group, so one place would get two Excel sheets. A save now stores a workplace typed as any list spelling (ignoring case, spaces and punctuation, as grouping does) under its list name, as the reader already did. A spelling two list places share stays as typed.
- **Noted for later, not now (Liam):** the review flow works well, but the design looks plain and much of the site is not self-explanatory for a newcomer. Both wait for a later design pass.

## D54 · T3.1 · The month's Excel file (Liam, Q11 and Q12)

- **What it holds (6.2):**
  - **The totals sheet** `סה"כ שעות`: one row per workplace in sheet order, each a formula pointing at that sheet's grand total, and a last row adding them up.
  - **One sheet per workplace**, in right-to-left view:
    - a row per confirmed name, compared ignoring capitals and spaces (the same rows as the month page, from the same code);
    - a column per day, 1 to 31;
    - a total per row and per day, as formulas.
  - **`שמות`**: each confirmed name once, with the Hebrew spellings on this month's tickets.
  - **`לא נכללו`**: one row per removed ticket.
- **Labels in Hebrew (Liam, Q11).** `מקום עבודה`, `שעות`, `סה"כ` and `מקום עבודה | עובד | תאריך | שעות | סיבה | הוסר על ידי`, with the reasons `הוסר`, `הוחלף בכרטיס חדש` and `נסרק פעמיים`. Worker names stay in English letters.
- **The file follows the current tickets (Liam, Q12).** A row or a sheet with no ready hours is left out, so a removal or a merge can make one disappear from the next download. "The layout only grows" holds while tickets are only added.
- **Only ready tickets count (6.1).**
  - Tickets still being read or reviewed are left out; the month page already says how many.
  - The file is made from whatever is ready, at any time.
  - A closing or closed month is refused, since its data is being deleted.
- **Exact hours.**
  - A cell holds the day's whole minutes added up, then divided by 60 once, shown with two decimals (D37). Nothing is rounded.
  - Two kept tickets on one day share their cell, and it holds their sum.
  - Each formula also stores its result, worked out from whole minutes, and Excel recalculates on opening.
- **No hours are left out silently.** The file is made only when every ready ticket of the month has its row. The ready tickets are checked one by one, not just counted.
  - **A download during reading waits.** Reading marks a clean ticket ready at once, but tickets join a workplace only once their whole upload is read (D45). Until then the download is refused with "Some tickets are still being sorted. Try again in a minute."
  - The same message refuses a ready ticket still in a place merged away. A merge moves every ticket, so this should not happen. It also refuses a ready ticket dated outside the month.
  - A ready ticket with no date or hours refuses the download as an error on our side. The checks never allow one.
  - Removed tickets may lack anything (one removed before it was read), so their cells may be empty.
- **One consistent picture.** The month, its rows, its ready tickets and its removed tickets are read together, in one database transaction. A removal or a merge half way through cannot show a ticket twice or not at all.
- **Text that could be a formula** (starting with `=`, `+`, `-` or `@`, as 6.2 says) gets a leading apostrophe.
  - **Tab and carriage return are escaped too.** The usual advice against spreadsheet formula injection lists them; it flags more for one character.
  - **The apostrophe shows in the cell.** exceljs 4.4.0 cannot hide it the way Excel does, and no other library is added.
  - **Pasting the names sheet as the names list drops it again.** The list reader removes a leading apostrophe only when one of those characters follows it, so a name like `'Neill` keeps its own.
- **Sheet names:**
  - the forbidden characters `\ / ? * [ ] :` and control characters are removed;
  - an apostrophe at either end is removed (Excel refuses one there);
  - a name is cut to 31 characters, including any ` (2)` added for a clash, so it never goes over;
  - clashes are found ignoring capitals, as Excel compares them, and the fixed sheet names are taken first;
  - an empty name becomes `מקום עבודה`.
- **The download.** `GET /api/months/:id/excel` (reviewers and admins) returns `hours-YYYY-MM.xlsx`. The reply tells the browser and any proxy not to keep a copy, as with the scans.
  - **The button.** The month page shows **Download Excel** while the month is open. It fetches the file and saves it, and is disabled while it works.
  - **When the file cannot be made**, the page says why in plain English, as it does for its other errors. A plain link would have shown the server's raw reply instead.
- **Left for T3.3:** counting downloads, which closing a month needs.
- **exceljs 4.4.0, pinned.** It is the last stable release; the newer one is a pre-release.
  - The audit reports one moderate problem in its `uuid` 8, which only affects uuid versions 3, 5 and 6 given a buffer.
  - exceljs uses version 4, so it does not apply, and CI's audit (high and above) passes. No override.

## D55 · T3.2 · The workplace PDFs (Liam, Q13)

- **One PDF per workplace, all in one ZIP or one workplace at a time** (6.3). Each page is one ticket's scan as it was stored when the upload was split (a JPEG), put into the PDF unchanged. A page of an uploaded PDF is stored at 200 dpi, so it prints at its paper's size; a photo keeps its pixels, and PDF viewers fit it to the page (nothing is shrunk or cut). Pages go by date, then name, then the order the scans came in. Scans are fetched one at a time, so only one is held besides the PDF being built.
- **Only ready tickets, the same ones the Excel counts.** Section 6.3 says "every non-excluded ticket", but 6.1 leaves tickets that are not yet ready out of every download, and the Excel and the PDFs must always agree (principle 7). So both are made from the same ready tickets, read the same way, with the same refusals: a closing or closed month, and "Some tickets are still being sorted. Try again in a minute." while an upload is still being sorted.
- **Never a PDF short of a ticket:** if a ticket's scan is missing from storage, the download refuses instead of leaving it out.
- **Names (Liam, Q13):** `<workplace> <Hebrew month> <year>.pdf`, for example `חוות גולן נובמבר 2026.pdf`. Characters Windows or a ZIP path cannot hold are removed (so a name can never point to another folder), and so are invisible format characters such as a right-to-left override, which could make a name read as something else. Long names are cut to 100 characters, a name that is a Windows device name (`CON`, `NUL`, `COM1`…) gets a leading `_`, and two names that would be the same, ignoring capitals, get ` (2)`. The ZIP is `tickets-2026-11.zip`. A single PDF's Hebrew name is sent the standard way for non-English file names (`filename*`), which the page reads; if that name is broken, the page uses its own.
- **An empty month gives an empty ZIP,** not a refusal: closing a month needs a download of each file (6.1), and a month whose tickets were all removed must still be closable.
- **The ZIP is written by our own short code, not a library** (no library the plan does not ask for): files stored without compression (the scans are JPEGs already), names marked as UTF-8 so Hebrew survives. Tests unpack it with .NET on Windows and Python on CI, tools independent of ours. Windows' own `tar.exe` cannot write Hebrew file names, so it is not used. There is no ZIP64, so a ZIP is limited to 4 GB, far above a month (about 300 MB).
- **Memory:** the server holds the month's PDFs in memory while it sends the ZIP (about the size of the month's scans). Marked in the code; if the production server runs short, the files can be sent one by one (T4.3).
- **pdf-lib**, already used for the printable ticket, is now a dependency of the API as well. It reads a small Buffer from the start of Node's shared memory pool, so each scan is given to it as a copy of its own.
- **The month page:** **Workplace PDFs** next to **Download Excel**, and **Download PDF** beside each workplace that has a ready ticket (named for screen readers as "Download PDF for <workplace>"), while the month is open. A refusal shows on the page, under the button that was pressed. A page opened before two places were merged still gets the PDF of the place they became.
- **A scan's storage key never reaches the browser:** it is read with the ready tickets, on the server only.
- **Left for T3.3:** counting downloads, which closing a month needs.

## D56 · T3.3 · Closing a month and deleting it (Liam: Q14, Q15, Q16)

- **Close month** (6.1) is allowed once the month's name is typed ("November 2026"; capitals and extra spaces do not matter, and the server checks it again), the Excel and the ZIP of all workplace PDFs were each downloaded at least once, and **every ticket of the month is ready or removed** (Liam, Q14). It is also refused while any ticket is being read (it may be dated in this month), and while a ticket dated in this month waits outside it for a date or a check. One workplace's PDF does not count as a download. Any reviewer may close (section 8). An unknown month is "no such month" whatever was sent.
- **The final files at close** (Liam, Q15): the Close window has a checkbox, ticked by default, "Download the final Excel and workplace PDFs now" ("Untick only if you already have the latest files"). Ticked, Close downloads the Excel, then the ZIP, and closes only if both arrived; otherwise it shows why and does not close. So the files kept are the month as it is closed. The server keeps the plan's rule only: at least one download of each, ever. A download is recorded after its file is built, under the month's lock, so one that races with Close is refused instead of being left behind.
- **The summary kept** (6.4): the ready tickets and their minutes (the final Excel's grand total), who closed it, when, and the month's name. It is written before anything is deleted, when the month becomes `closing`.
- **No "month closed" audit entry** (Liam, Q16: "the summary is enough"). The summary already says who closed it and when, and an entry would be the one row about the month outside the summary. This bends section 8's "every change writes an audit entry" on purpose.
- **What is deleted**, by a job that is tried again until everything is gone: each ticket's scan in file storage, then the tickets with their flags and readings, their history (including entries written while a ticket waited outside any month), and each upload left with no tickets, with any page of it the splitter stored just before a crash. Then the month's workplaces, downloads and history. Files go before rows: a crash in between leaves rows the next run deletes, never scans nothing points to. A ticket that moves to another month drops its answered "same place" and "same ticket" questions, which name the old month's places and tickets.
- **Only a `closing` month is purged.** An open month, or any other month, is never touched; an upload still holding another month's page, or still being split, stays. A ZIP being built when its month starts closing says "This month is being closed or is closed." rather than failing.
- **A month nobody closes is deleted 60 days after its last day** (6.1), even if nobody downloaded it; it is then summarised as closed by nobody. From day 50 a banner on Home and on the month page says when. Both clocks must agree: the app's date in Israel (which tests fix) and the database's own, so one wrong clock never deletes a month early.
- **A nightly check** (03:00 Israel time, and once when the worker starts) does this, finishes any purge left halfway, and deletes what no month holds any more: removed tickets outside any month whose month is already closed (they carry a "month closed" flag, or are dated in a closed month; 6.1.7), with their scans; and uploads left with no tickets for a week, with their pages and history. A removed ticket dated in an open month, or one waiting for a date, stays. Local note: the November 2026 test months (the dev database and the gate set) will be deleted on 29 January 2027 when a worker runs.
- **The lists go with the last open month** (5.4), but not while a file is being split or read; the nightly check then deletes them once it is quiet. Creating a month and deleting the lists share one lock (taken before any month's own lock, so the lock order is the same everywhere), so a month cannot start while the lists are being deleted.
- **The reader joins a month under its lock** and checks it is still open, so a ticket read just as Close begins gets `MONTH_CLOSED` instead of slipping in after the purge passed.
- **Tests** never delete by the real clock: the check takes "today" from the reading settings, which tests fix. The API tests now allow 20 seconds each however they are run (database and file storage are slow on some machines).
- **Known gaps, accepted:** the job queue keeps finished jobs (ids only, never values) for a day (the new queues) or a week (uploads), within the backup window; earlier history of a ticket that moved months goes with the old month; an uploaded file whose splitting crashed between its last two steps stays until the bucket's rule for `uploads/` deletes it (2 days, section 12); old object versions are left to the bucket's rule (6.4, T4.3); a download is recorded when its file is sent, not when its snapshot was read (the checkbox covers the difference).

## D57 · Phase 3 gate · Passed: the Excel totals for the Phase 0 set match the answer file exactly

- **The gate** (plan section 13): "Excel totals for the Phase 0 set match `truth.csv` exactly."
- **The check (2026-11-23 and 24, local, no reading cost).** The month's Excel was built from the 45 real tickets reviewed at the Phase 2 gate (D53). Every workplace's total and the grand total (21,110 minutes, 351.83 hours) equal the answer file. Every formula adds up: each worker's row, each day and each sheet. The two Morphium places count as one, as Liam answered in D53.
- **Before the check,** one ticket saved before the D53 fix was saved again so it joined its listed workplace. Two others saved before that fix still show as sheets with English names, with correct hours; new tickets cannot do this.
- **The other Phase 3 pieces were checked on the same data.** The workplace PDFs held all 45 original scans, each in its own workplace and in date order (D55). Closing a throwaway copy of the month left only its summary, 45 tickets and 351:50 hours, and an empty storage bucket (D56).
- **Liam's checks:** he opened the Excel and approved it (the styling is plain on purpose and comes later), and he checked the workplace PDFs in Windows Explorer.
- **Next (Liam):** a December trial on a real month. He copies one or two workplaces' tickets onto printed Tally tickets by hand, then the Excel totals are compared with the agency's own December figures and the review is timed.

## D58 · T4.1 · The security pass against section 11

- **Already met, with tests:**
  - invite-only accounts;
  - argon2id passwords of 12 characters or more on every path;
  - sessions: random tokens stored as hashes, in an HttpOnly, Secure, SameSite=Lax cookie, ended after 12 idle hours, on logout or on disabling;
  - the login limits;
  - one-use invites for 7 days, stored as hashes;
  - a double-submit CSRF check on every change made while logged in;
  - a guard that refuses any route without an access rule;
  - signed storage links for 5 minutes and one key, with keys from random ids;
  - file type checked by content, with size, page and pixel limits;
  - images re-encoded;
  - Zod on every input and Prisma for all database access (raw SQL only as parameterised templates);
  - ticket text and lists kept out of the prompt's instructions;
  - Excel escaping;
  - secrets only in the environment, with `.env.example` complete and nothing secret in git history;
  - pinned dependencies and `pnpm audit` in CI;
  - plain errors with no stack traces, no CORS, and Express's 100 KB body limit.
- **Fixed in T4.1:**
  - **The caller's address behind the proxy.** The API trusts a proxy on the machine or on a private network (`trust proxy`: loopback, link-local, private). The caller's address is the last one that is not private, so an address the caller adds in front is ignored. Without this, every login behind Caddy would seem to come from one address, and 50 failures from anyone would lock everyone out. Express's `X-Powered-By` header is gone. The tests now run the same HTTP settings as the server.
  - **Untrusted PDFs.** Poppler is stopped after 30 seconds, both for reading a PDF's details and for each page. A page drawn larger than about 50 cm is rendered at a lower resolution, so its image is at most 4000 pixels long; A4 and A3 pages still render at 200 dpi. The page is measured and rendered by the same box, its crop box (the page as shown): the security review found that measuring one box and rendering the larger media box bypassed the cap. A size that cannot be read, or a page too large even at 1 dpi, fails that page instead of rendering it blank or full size. A split also stops after 25 minutes, before its job would expire at 30: the pages left are tried with the next attempt, keeping those done, and are recorded as failed on the last. Before, one odd PDF could hang an upload or crash the worker again and again. The local tools that render a whole PDF at once (Phase 0) have no time limit; uploads never go through them.
  - **The file split is the file checked.** A signed upload link works for a few minutes, so a file could be replaced after it passed the checks. The worker now splits only a file of the checked size and SHA-256. Otherwise every page is marked as failed, and the job is not retried.
  - **Login from another site's form.** Logging in and accepting an invite have no session to check a CSRF token against. They now accept only JSON, which a form on another site cannot send. The CSRF cookie is renewed at every login, so a token planted beforehand is useless.
  - **A test lists every route,** found through every module the app imports, including handlers a controller inherits, and at least the 25 of section 8. Each has an access rule, and only logging in and accepting an invite are public, both POST.
  - **The workplace id of one workplace's PDF is checked as a UUID,** like every other id.
- **Notes, no change:**
  - A download of the Excel or the PDFs is counted by a GET, so a link on another site could count one. Closing still needs a typed name, a checked POST and, by default, fresh downloads (D56).
  - Knowing someone's email, an attacker can keep that account locked by failing 10 times every 15 minutes, and can learn that the email exists after 10 failures. Both follow from section 11's thresholds; the owner can be unlocked by another admin (D41).
  - A photo may still be up to 268 million pixels, so the server needs memory for that (T4.3 sizing).
  - The per-computer login limit counts one address. Someone with a block of IPv6 addresses (often a whole /64) can change address and keep guessing; the per-account lock after 10 failures still holds. Low priority, no change now.
  - The `__Host-` cookie prefix (which stops a site on a sibling subdomain from planting a cookie) was considered and skipped: renewing the CSRF cookie at every login already makes a planted token useless, and the rename would touch the web app and every test that names the cookies.
- **Content Security Policy for T4.3:**
  `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' <bucket>; connect-src 'self' <bucket>; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`
  - `<bucket>` is the S3 address, because the browser uploads to it and shows scans from it.
  - A nonce for styles was rejected. It needs three moving parts (Vite, an Emotion cache, and Caddy writing a new nonce into each page) to stop only style injection, while React already escapes everything it shows and no inline script is allowed. To be checked in a browser behind the real Caddy.
- **T4.3 checklist:**
  - HTTPS with HTTP redirected.
  - HSTS: `Strict-Transport-Security: max-age=31536000`.
  - The CSP above, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on `/api/*`.
  - The API and worker ports are never published, nor the Postgres and MinIO ports.
  - Caddy's `trusted_proxies` is left unset, so Caddy replaces any `X-Forwarded-For` the caller sends. No CDN or load balancer goes in front unless `trusted_proxies` is set for it.
  - Caddy must see the callers' real addresses, not Docker's: turn on Docker's `ip6tables`, or turn off its userland proxy, or run Caddy with host networking. Check `req.ip` once over IPv4 and once over IPv6.
  - Postgres over TLS (`sslmode=verify-full`), reachable only from the app's network.
  - Optional headers: `Permissions-Policy` (nothing allowed) and `Cross-Origin-Opener-Policy: same-origin`. If a web manifest is ever added, the CSP needs `manifest-src 'self'`.
  - The S3 bucket:
    - public access blocked;
    - encryption at rest;
    - versioning, with old versions deleted after 1 day;
    - `uploads/` deleted after 2 days;
    - CORS allowing PUT only from `APP_URL`;
    - the app's key limited to get, put, delete and list on that bucket.
  - Containers run as a non-root user, with poppler installed. `APP_URL` is set. Production secrets are kept in the server's environment, never in the compose file.
- **Left to T4.2:** logs with no ticket values (Prisma's error text can hold names, so log codes and ids); Sentry with bodies and cookies removed; `GET /health`, which goes in the route test's list.

## D59 · T4.2 · Logs, error reports, the health check and backups (Liam: Q17)

- **Logs hold codes and ids, never ticket values.** A database or library error's text can quote the values it was given (a Prisma error can say `(firstName)=(Kwame)`; an Excel error names the sheet, a workplace). One rule, `safeError` in `apps/api/src/observability.ts`, keeps an error's name, code, status and the lines of code it passed through, and keeps its text only for answers the app chose (`HttpException`) and for errors of a system call (`connect ECONNREFUSED …`), which name no ticket; Node's other errors (`ERR_…`) can quote the value they were given, so only their code is kept. Lines of a message that look like stack lines are never taken for them. It is used for every request error, every failed job, pg-boss's own errors and a page that could not be split. Debugging uses the code, the ids and the stack lines.
- **Format:** Nest's own logger, one JSON line per event when `NODE_ENV=production` (set in T4.3's Dockerfile), readable text locally. No logging library. No log line per request; Caddy's access log is a T4.3 choice.
- **Requests:** an error the app answered on purpose (4xx) goes out as before. Anything else is logged and reported safely and answered with Nest's usual `{"statusCode":500,"message":"Internal server error"}`, so Nest's own handler never logs its text. The log names the route's pattern, never the address (a query string can hold a name).
- **Jobs:** a failed job is logged with its queue, job id and upload or month id, reported to Sentry on its last attempt only, and passed on to pg-boss as `<queue> failed: <code>`, because pg-boss keeps the error's text in its own table (D56: ids only). A ticket that could not be read is logged with its id; the reason stays in its flag, which a reviewer sees.
- **Crashes:** an uncaught error is logged safely, reported, and the process stops, as Node would. A failure while starting up (before any ticket is touched) prints in full, so "DATABASE_URL is not set" stays readable.
- **Sentry (`@sentry/node` 11.12.0, the newest release at least two weeks old):** on only when `SENTRY_DSN` is set, so never locally or in tests unless a test turns it on with a fake transport. No automatic capture (`defaultIntegrations: false`, no Express patching, no breadcrumbs): only what the app reports. Every event goes through an allow-list that keeps the error's type, its safe text or code, where it happened, and the ids the app tagged it with; request data, cookies, headers, user, breadcrumbs, extra data and messages are dropped. Server only: the web app has no Sentry (browser errors could carry what is on screen). Liam's choice (Q17): a free account in his name, alerts to him, data stored in the EU, set up in T4.3.
- **`GET /api/health`** (section 8): public, a GET, so the T4.1 JSON rule does not apply. It checks the database (`SELECT 1`), file storage (`HeadBucket`, allowed by the List permission in D58's checklist) and the job queue, 3 s each, and answers `200 ok` or `503 unavailable`, as plain text, naming nothing; the failing check is in the logs. One answer is reused for 5 s, so a flood of requests runs at most one round of checks every 5 s. It says nothing about the worker; T4.3 may watch the worker another way.
- **Backups (6.4, section 12):** the managed database keeps daily backups for 7 days, and S3 keeps old file versions for 1 day, so a closed month is gone everywhere within a week, as planned. A test (`restore.test.ts`) dumps the app's two schemas with `pg_dump`, restores them into a new database and checks every table has the same rows, a closed month comes back closed with only its summary, and the job queue starts on it. `pg_dump` runs inside the Postgres container (`docker exec`, found by its image), so its version always matches the server's: CI's service container and the local compose one use the same image, and GitHub's runner has Docker. CI fails if the container is missing; locally the test is skipped without Docker.
- **The real restore drill** (T4.3, then once a year): restore the newest managed backup into a new database (never over the live one), point a copy of the app at it, log in and compare the months' counts; undelete one test file in S3 by removing its delete marker; record the date here.
- **For the developer, after a restore to an older point:** always restore the newest backup. Months closed after that point come back open: note the closed months on Home before restoring and close them again afterwards (their scans are gone, so mark them `closing` and the nightly check deletes them). Scans uploaded after that point stay in storage with no upload left in the database: list the folders under `pages/` and delete those whose upload id is not in the `Upload` table (`aws s3 rm s3://<bucket>/pages/<id>/ --recursive`); the paper is uploaded again. A nightly sweep for this was considered and left out: a restore is a rare, deliberate step a developer already takes.
- **Recovery guide:** `README.md`, one page, plain English, each step marked "you can do this" or "call a developer"; the developer details are here.
- **For T4.3:** a secure copy of the production settings (the README points to it); a restart policy on the containers (`restart: unless-stopped`), so a restarted server brings the app back by itself; and an error handler on any real file stream a download may add later (`StreamableFile.setErrorHandler`), because an error after the reply has started cannot go through the error filter.

## D60 · T4.3 · The server: images, Caddy, compose, deploy (Liam: Q18, Q19, Q20)

- **Where it runs (Liam, Q18–Q20).** One DigitalOcean server in Frankfurt (2 vCPU, 4 GB, x86, $24 a month) and a DigitalOcean managed Postgres 16 in Frankfurt (1 GB, $15.15 a month, daily backups and point-in-time restore for 7 days, reachable only from the server, TLS). Files in AWS S3, Frankfurt (`eu-central-1`). About $40 a month in all, before reading costs. The site is a sub-address of the agency's own website (the name is not chosen yet; whoever manages the agency's DNS adds an A and an AAAA record). Every account is in Liam's name, paid with the agency's card; the reading key is in the agency's own Anthropic account with a monthly spending limit; every login is in a free password manager in Liam's name.
- **Images.** `docker/app.Dockerfile` (the API and the worker; the worker sets `MODE=worker`) and `docker/web.Dockerfile` (Caddy with the built web app), pinned by version and digest (Node 22.23.3 on Debian bookworm-slim, Caddy 2.11.7). The app image keeps the workspace layout, because `@tally/shared` is TypeScript and Node strips types only outside `node_modules` (D47), and keeps the API's dev dependencies, because the `prisma` CLI runs the migrations. Neither runs as root. Poppler and OpenSSL are in the app image.
- **Nothing private gets into an image.** `.dockerignore` is an allow-list: the package files, `packages/shared`, `apps/api`, `apps/web` and the Caddyfile only. `docker/scan-image.sh` fails the build if an image holds `.env`, `names.txt`, `workplaces.txt`, `truth.csv` or any CSV, a scan, any picture or PDF outside installed packages (the images have none of their own), fixtures, tools, docs, git or Claude files. CI and every deploy run it.
- **`docker/compose.prod.yml`.** The API listens only on the server itself (`127.0.0.1:3000`); Caddy runs with host networking, so it sees each visitor's real IPv4 or IPv6 address (D58) and is the only way in. The API and the worker drop every Linux capability and cannot gain any (`no-new-privileges`); the worker may use at most 2 GB of the 4 GB, so a very large photo (D58) or ZIP restarts only the worker (its job is retried) and never starves the API or Caddy. Every service restarts by itself (`unless-stopped`) and keeps rotated logs (Docker's `local` driver). The API has a health check; the worker has none, a crash restarts it. The database's CA certificate is mounted read-only from `/opt/tally/db-ca.pem` (mode 644); if it is missing the app does not start, instead of finding an empty folder. Settings and secrets come from `/opt/tally/.env`, which never leaves the server. `S3_BUCKET`, `S3_REGION`, `APP_URL` and `TALLY_VERSION` must be set, or nothing starts.
- **The Caddyfile** gives automatic HTTPS (HTTP redirects), and the headers of D58: HSTS (one year, without `includeSubDomains`, so the agency's other sub-addresses are not forced onto HTTPS), the Content Security Policy (with the bucket's address for uploads and scans, and `style-src 'unsafe-inline'` for MUI), `nosniff`, no referrer, a Permissions-Policy, `Cross-Origin-Opener-Policy: same-origin`, no `Server` header. `/api/*` goes to the API, never cached; `/assets/*` are the built files, cached for a year (their names change with each build), and a missing one is a 404; every other address gets the app. No access log (addresses are personal data), no admin endpoint (`admin off`), and `trusted_proxies` is not set (D58).
- **The database connections.** The smallest managed database allows about 22. Each process (API and worker) opens at most 4 for Prisma and 4 for the job queue: 16 in all, with room for a migration and the admin script.
- **Migrations get their own address.** Prisma's migrate engine writes TLS settings differently from the app's driver (`sslmode=require&sslcert=<CA>&sslaccept=strict` against `sslmode=verify-full&sslrootcert=<CA>`), so `prisma.config.ts` takes `MIGRATE_DATABASE_URL` when it is set, else `DATABASE_URL`. Not testable locally (no TLS there): the first deploy proves it, and a failed migration stops before the new release starts.
- **Deploy (`.github/workflows/deploy.yml`).** A pushed tag `vX.Y.Z` runs the CI checks first (`ci.yml` is reused), then the deploy. The tag is checked against `^v[0-9]+\.[0-9]+\.[0-9]+$` before anything uses it. The images are built on GitHub, scanned, and copied to the server over SSH (`docker save | ssh docker load`): no image registry, no registry token on the server. On the server the migrations run first, in a one-off container of the new version (`TALLY_VERSION=<tag> docker compose run …`); only once they succeed is the new version written into `.env` (added if missing) and `docker compose up -d` started, so a failed migration leaves the running release and its `.env` as they were. Afterwards the 3 newest images of each kind (by creation time) are kept for rollbacks; the one just deployed and any a container uses are never removed, and unused leftovers are pruned. The workflow then waits until the site answers `ok`.
- **The audit in a deploy only warns.** `pnpm audit` blocks every pull request. In a deploy it runs but cannot stop the release (`continue-on-error` when the run is for a tag): an advisory published after the code passed must not block a release, least of all the one that fixes it. The smallest change: one line in `ci.yml`, no inputs.
- **Rollback or redeploy:** Actions, Deploy, Run workflow, choosing the earlier tag under "Use workflow from". The checks are skipped then: that tag already passed them when it was released. Migrations are backward compatible (section 12).
- **What GitHub holds.** Only the SSH key, the pinned host key, the host and the user (secrets of a `production` environment that only `v*` tags may use) and the site's address (a variable). Secrets reach the scripts through `env:`, never written into them. The workflows can only read the repository (`permissions: contents: read`), and every action is pinned by commit. The app's secrets never pass through GitHub.
- **The `deploy` user** can run Docker, which on this server equals root. Accepted: its key is limited (`restrict`); only admins may create `v*` tags (a tag ruleset) and only those tags reach the `production` environment; two-step login is required on every account that could misuse it.
- **Secrets reach the server only through `docker/set-secrets.sh`,** run on the server from DigitalOcean's web console. It asks for each secret with hidden input and writes `KEY='value'` lines (mode 600), so `$`, `#`, `&` and spaces survive exactly (tested with `docker compose config`); a value containing `'` is refused. For the database it asks only for the password (hidden), then the host and port (shown), and builds both database addresses itself, encoding the password. Nothing secret goes through chat, email or GitHub. A copy of each goes into the password manager.
- **`docker/server-setup.sh`** prepares a new Ubuntu 24.04 server once (safe to run again): Docker from Docker's own package list; automatic security updates that restart the server when needed at 02:00 UTC (04:00 or 05:00 in Israel, after the nightly month check at 03:00 Israel time); a firewall allowing only 22, 80 and 443; 2 GB of swap; SSH keys only (`/etc/ssh/sshd_config.d/00-tally.conf` turns off passwords and keyboard logins, checked with `sshd -t` and `sshd -T`; root keeps its key); the `deploy` user; and `/opt/tally` (mode 700) with `set-secrets.sh` and `db-owner.sh`. **`docker/aws-s3-setup.sh`**, pasted into AWS CloudShell, creates the bucket as D42 and D58 ask (public access blocked, encryption, versioning, the lifecycle rules, CORS allowing only `PUT` from the site, HTTPS only) and an IAM user that can only read, write, delete and list in this bucket. It is safe to run again: it creates only what is missing and makes a key only for a new user. It refuses a site address ending in `/`, which CORS would never match.
- **Rehearsing it locally (`docker/compose.local.yml`, `docker/local.env`).** The production images and `compose.prod.yml` with a throwaway Postgres and MinIO in their own project (`tally-local`, database `tally_local`, bucket `tally-local`), never the development stack. The API, worker and Caddy share MinIO's network, so `http://localhost:19000` is the same storage for the API and for the browser. `docker/check-local.sh` checks it through Caddy (health, `no-store` on `/api`, the HTTPS redirect, every header, the app for any address). CI's `images` job builds both images, scans them, checks they do not run as root and that poppler is there, starts the rehearsal, migrates and runs those checks.
- **Done when (section 13 sets none for T4.3; this is it).** The pull request: both images build and pass the scan in CI, the `images` job passes, `pnpm lint && pnpm typecheck && pnpm test` pass, the local rehearsal passes `check-local.sh`, and a browser run on it (log in, upload, review with the scan shown, download the Excel and the ZIP) shows no Content Security Policy errors. Liam's check: he repeats that browser run on the rehearsal (Chrome or Edge).
- **First-time setup, in this order.** _Liam_ (only a person can sign up, pay and pass the checks):
  1. turns on two-step login everywhere it exists: GitHub, DigitalOcean, AWS (root user), Sentry, the Anthropic console, the password manager, and the DNS provider if possible;
  2. in GitHub, creates the `production` environment limited to tags `v*`, and a tag ruleset so only admins can create `v*` tags;
  3. creates the DigitalOcean account (agency card), adds the SSH key he is given, creates the server (Ubuntu 24.04, 4 GB, Frankfurt, IPv6 on) and the database (Postgres 16, 1 GB, Frankfurt, same network, the server as its only trusted source); in the database's control panel adds the user `tally` (DigitalOcean generates its password) and the database `tally`; downloads the CA certificate;
  4. creates the AWS account (agency card) and, in CloudShell in Frankfurt, pastes the one `aws-s3-setup.sh` command with the bucket name and the site's address, then saves the printed key in the password manager;
  5. creates the free Sentry account in the EU region with one Node project, and copies its DSN;
  6. creates the reading key in the agency's Anthropic account, with a monthly spending limit;
  7. asks whoever manages the agency's DNS to add the A record (the server's IPv4) and the AAAA record (its IPv6) for the chosen sub-address.

  _The developer (Claude):_ runs `server-setup.sh`; copies the CA certificate to `/opt/tally/db-ca.pem` (mode 644); writes the non-secret lines of `/opt/tally/.env` (`APP_URL`, `S3_REGION=eu-central-1`, `S3_BUCKET`, `S3_ENDPOINT=` empty, `EXTRACTOR=anthropic`, `REVIEW_EVERYTHING=true`); adds the GitHub secrets (`SSH_HOST`, `SSH_USER`, `SSH_PRIVATE_KEY`, and `SSH_KNOWN_HOSTS`, built from the host-key fingerprint shown in DigitalOcean's web console, not from the first connection) and the variable `APP_URL`. _Liam_, in DigitalOcean's web console, runs `sudo bash /opt/tally/db-owner.sh` (pasting the doadmin connection string, not shown) and `sudo bash /opt/tally/set-secrets.sh` (pasting each secret). Once the DNS answers, _the developer_ pushes the first tag (with Liam's go). Then _Liam_ creates the first admin in the web console, typing the email and the password (not shown):
  `cd /opt/tally && sudo docker compose run --rm api node --experimental-strip-types --disable-warning=ExperimentalWarning apps/api/src/seed-admin.ts`

- **Go-live checks, recorded in a follow-up docs change before the pilot:** a tag deploys and its migrations ran (this proves the migrate TLS address); `https://<site>/api/health` answers `ok`; from outside, only 22, 80 and 443 are open; one failed login over IPv4 and one over IPv6 each appear in `LoginFailure` with the caller's real address; a TLS checker shows HSTS and the headers above; `aws s3api get-bucket-…` and `get-public-access-block` show the settings above; an upload from the real site works, the first real test of the bucket's CORS (the rehearsal's MinIO does not check CORS); a Sentry test event reaches Liam's email; Liam logs in on the real site and repeats the browser run; the README's "where things are" table is filled in.
- **Checked locally (2026-11-24/25), after the review fixes:**
  - Both images build, pass the scan, and run as non-root (app uid 1000, Caddy as `caddy`). The scan was shown to fail on images with `names.txt`, `fixtures/`, `.claude/`, `truth.csv` or a `.jpg` planted in them.
  - poppler is in the app image. The migration one-off applied every migration to the rehearsal database.
  - `check-local.sh` passed (health `ok`, `/api` not cached, HTTP to HTTPS with 308, every header, no `Server` header, the app for any page address), and a missing `/assets/` file is a 404.
  - The API and the worker run with every capability dropped and `no-new-privileges`; the worker is limited to 2 GB. All three services restart by themselves and use the `local` log driver.
  - In a browser: log in, upload a blank printed ticket straight to storage, the fake reading, the review screen with the slip and the whole scan, the Excel and the ZIP. **No Content Security Policy errors**, and MUI styles applied. After the fixes, a second login also showed none.
  - `seed-admin` run non-interactively (email and a test password on its input) created the admin, who then logged in.
  - `set-secrets.sh` (in a Linux container) wrote values with `$`, `#`, `&` and spaces that `docker compose config` read back exactly, refused one with a `'`, and encoded a database password into both addresses.
  - `db-owner.sh`'s way of passing the connection string (on the container's input) changed a database's owner on the rehearsal.
  - Not checkable locally: Let's Encrypt, real visitor addresses, the managed database's TLS, Prisma's migrate TLS address, the bucket's CORS, and GitHub Actions itself.
- **Restore drill:** in the first week after going live, before any pilot data (D59): restore the newest backup into a new database cluster, point a copy of the app at it, compare the counts, delete the copy; undelete one test file in S3. Record the date here.
- **Left for later:** watching the worker beyond its restart policy (D59); the IPv6 /64 gap in the login limit (D58).

## D61 · Phase 4 · Tally runs at home first; hosting is kept for later (Liam)

- **The first real use is one Windows laptop at Liam's home, used by his father.** No one else uses it for now. So the go-live (D60's runbook) is not done: no server, managed database, S3 bucket, Sentry, web address or monthly cost.
- **One app, not two branches.** A second branch would need every fix copied by hand and would drift. The hosted parts (T4.1–T4.3) stay in the code unused; the tag `hosted-ready` marks the version they were finished at (it does not start a deploy: only `v*` tags do). If other people want Tally later, D60's runbook still applies, with every fix made since.
- **No features are removed now.** Removing tested code carries its own risk. What a home user does not need (invites, roles, the admin screens) is hidden or simplified in the design pass, which Liam asked for (still to come).
- **Next:** a home setup task (T4.4): Docker Desktop on the laptop, a "Start Tally" shortcut that starts the production images on the laptop and opens the browser, the reading key typed in once. Then the pilot (T4.5) runs on that laptop.

## D62 · T4.4 · The home laptop: three double-click files (Liam)

- **The production images, on the laptop.** `docker/compose.home.yml` adds to `compose.prod.yml` what the laptop lacks: Postgres and MinIO on the laptop, in their own Docker project (`tally-home`), restarting by themselves, so Tally comes back when the laptop starts (Docker Desktop starts at sign-in). The API, worker and Caddy share MinIO's network, as in the T4.3 rehearsal. Everything listens on 127.0.0.1 only.
- **Plain `http://localhost:8080`, no certificate.** Browsers treat localhost as secure, so the `Secure` login cookies work and there is no "not secure" warning (checked in Chromium). The production setup keeps HTTPS.
- **Three files in `home/`**, each a line calling `home/tally.ps1` (Windows PowerShell 5.1):
  - **Install Tally** (once): asks for the reading key (hidden), writes `home/tally.env` with random passwords for the laptop's database and storage (never committed; running Install again keeps it, and so the data), builds both images, upgrades the database, starts Tally, creates the login with `seed-admin`, and puts a Tally shortcut on the desktop.
  - **Open Tally** (the shortcut): starts Docker Desktop and Tally if needed, waits for `/api/health`, opens the browser. About 5 s when running, 20 s from stopped.
  - **Update Tally**: `git pull --ff-only`, rebuild, upgrade the database, restart. Data stays.
  - A failure shows one plain sentence and "Nothing is lost", and the window stays open.
- **What the review found, fixed and tested:** Windows PowerShell 5.1 stops a script when a native program's redirected error output says "Docker is not running", so Open would never have started Docker Desktop (now checked with a stand-in `docker` that fails once). If storage restarts alone, the app, worker and Caddy (on its network) stop answering; Open then starts them afresh (checked by restarting storage). Install refuses to write new passwords over existing data when `tally.env` is missing (checked). The `.bat` files end with `& exit /b` on the same line, so Update replacing them mid-run is safe.
- **Logged in for 30 days** (Liam): `SESSION_IDLE_DAYS=30` on the laptop only; it must be 1 to 30 (the session cookie's own limit) or the app does not start. Hosted Tally keeps 12 hours.
- **The login questions (Liam, after setting up the laptop):** the password shows a `*` per character typed, and a wrong email, a password under 12 characters or two different passwords ask again, instead of ending with no login.
- **A forgotten password:** run Install again and create a login with another email; the old one can be removed on the Admin page. No reset screen (not in the plan).
- **No backups on the laptop:** the paper tickets are the backup (D61).
- **Checked on this computer:** Install from nothing (build, five migrations, start, health), login and a reload with 30-day cookies, an upload read by the fake reader, the review screen's images from storage, the Excel and the ZIP, no Content Security Policy errors; Open when running, after a stop with the ticket still there, after storage restarted alone, and with Docker reported as not running. Not checkable here: the hidden key prompt, the login questions typed by a person, and a real reboot (Liam's checks on the laptop).

## D63 · T5.1 · The design pass: one page per purpose, the official-form look (Liam)

- **Who it is for:** Liam's father, alone on the home laptop (D61), not used to computers, with a mouse. English screens in plain words. Recorded in the design tool's product file (impeccable, kept local, not in the repository).
- **One page, one purpose (Liam's layout):**
  - **Home:** the current and previous month as cards (what to do next, the counts, Open), a notice with "Add the dates" when tickets have no readable date, and an upload panel on the right. No month choice on upload: each ticket goes to the month written on it (Liam: option c).
  - **The month page:** numbered sections in the order of the work: 1 Check the tickets (and workplace questions), 2 Download the files, 3 Close the month; then all its tickets with search. Other open months are linked here, not on Home.
  - **Checking** lives under the month: `/months/<id>/check/<ticket>`. `/review` remains for tickets with no date yet.
  - **Spelling lists:** their own page, `/lists`.
  - **The bar:** Tally, Home, Spelling lists; on the right **Print tickets** (downloads the blank-ticket PDF at once) and the account menu (Logins, Log out). Invites and roles are unchanged, under Logins.
- **The look, "the official form":** chosen by Liam from three directions on the design tool's decision page. Navy (#1b2a4a) bar and actions on white, hairline-ruled panels over a pale blue-grey page; each month's counts in a ruled row where the number to act on is the largest; one rubber stamp per month (Open, Checked, Closing, Closed). Red only for removing and errors. MUI's theme only, no new library. Buttons at least 42px high for a mouse user.
- **Plainer words:** Check (not Review), Correct, next; Cheaper / Faster; Read again; "Name in English (for the Excel)". Skip, Read again and Remove ticket are under **More** on the check screen; the flag filter opens on request.
- **The check screen's time notes:** Start, End and Total stay side by side; their notes and "the paper really says this" boxes are full-width lines below them, each starting with the field's name and tied to its box for screen readers (they used to wrap into narrow columns).
- **Review findings declined on purpose:** the screens keep Windows' own Segoe UI rather than a self-hosted display face (the laptop is Windows, it reads well, and no font file needs shipping); the spelling lists keep their field labels "Workplace list" and "Names list" (screen readers and the tests find the boxes by them).
- **Not changed:** what Tally does, its checks, the Excel and the PDFs. Close month stays clickable while tickets are left to check; its dialog says why it cannot close yet, and the server refuses (Q14).

## D64 · The Excel looks like the agency's own file (Liam)

- **Why:** people still read the Excel. Liam gave one of the agency's monthly files; its look was read once (styles only, no names copied) and built into Tally's export. Tally still never reads or updates the agency's files.
- **Workplace sheets:** the heading row (`עובד`, 1–31, `סה"כ`) and the names column in bold Arial 12, centred, light orange; every day a box with thin black lines, even when empty; the row's total bold; the bottom total row light green, its name and the grand total bold. Columns 16 (names), 5.6 (days), 8.8 (total); rows 15.6 high.
- **The totals sheet:** headings bold on yellow; places bold and centred; hours centred; the total row bold, size 14, on yellow. Columns 22 and 13.
- **Fixed colours** (not the workbook's theme), so the file looks the same on any computer.
- **Whole hours without decimals** (Liam): 8 rather than 8.00; anything else keeps two decimals, 7.50 (D37). The value is still exact minutes ÷ 60; only how it shows changes.
- **Left out on purpose:** the agency file's extra totals columns (`רגיל`, `בוקר`, `*57`, `*60`: pay types or rates, never stored, rejected idea); the cells someone coloured by hand.
- **Also fixed:** the backup test picked whichever Postgres container was running first; with the home Tally running on the same computer it chose the wrong one. It now picks the one serving the test database's port.

## D65 · Prompt caching: the same reading at about a third of the price (Liam)

- **Why:** a reading costs about 15 cents a ticket (D38, D53). Each request is about 20,000 tokens, and all but the ticket's own images (about 1,500 tokens; more with pass B's field crops) are the same for every ticket of an upload: the instructions, the field list, the spelling lists and the answer format. Anthropic's prompt caching bills a repeated start at 5% of the input price on Opus 5.5 (stacking with the batch discount); writing it costs 2× for an hour or 1.25× for 5 minutes.
- **Accuracy (Liam's condition):** caching does not change answers ("The response you receive is identical to what you would get if prompt caching were not used", Anthropic's documentation). What the model sees changes in two small ways: the field list with the lists now comes before the images instead of after, and passes A and C end with one fixed sentence after the image ("The ticket to read is the image above."), because Anthropic advises text after images. Everything else (texts, images, image order, instructions, answer format, effort) is the same; this was checked against a copy of the old requests. The prompts are unchanged (`prompts/v4` is a copy of `v3`; the request layout is what changed).
- **Batches:** requests in one batch that share their start, at least 3 of them, are marked for the 1-hour cache; one of each is read straight away first (full price, a few cents) and writes the cache, then the rest go as the batch, as Anthropic advises (hits in batches are best-effort). Straight away rather than as a batch of one, so a round waits about a minute longer, not a whole extra batch. Fewer than 3 are not cached: the write would cost more than it saves.
- **Immediate mode ("Faster"):** the 5-minute cache, always. A single ticket pays a little more (the write is 1.25×); every following ticket of the upload saves.
- **Checked before use (Liam, 2026-11-25):** the old layout was not read again: the saved answers of the Phase 0 run (D38) were replayed through today's checks for free, and gave the same result as then. The new layout then read the 12 tickets of the first Phase 0 scan in batch mode, about $1.10: **0 wrong values accepted** (old: 0), **20 boxes to a person** (old: 20), 52 accepted (old: 52); 64 of 72 boxes the same, and of the other 8, three more boxes went to a person, three fewer (all right), two flagged both times with another guess. 12 of 12 tickets needed a person (old: 10). About as much as two old runs differ (D38 against D53). The cache worked: 517k tokens read from it, 111k written; about 9 cents a ticket against 14.5 (the write is a fixed cost per round, so larger uploads cost less). Liam chose not to read the other 33 (about $2.30): the December trial is the larger check, and the stored cache counts show its real price.
- **Measured, not assumed:** each reading's cache reads and writes are stored (`Reading.cacheReadTokens`, `cacheWriteTokens`) and the Phase 0 runner prices them.

## D66 · The *57 rate and the morning hours (Liam, with his father)

Liam changes two rejected ideas, "storing rates or pay" and "hours without a ticket", within the limits below, so the Excel has the agency's own totals columns. A critic reviewed the plan before it was built.

- **The totals sheet:** מקום עבודה | רגיל | בוקר | \*57 (רגיל replaces "שעות"). Each column is summed apart; there is no combined total (this changes D54's last row adding everything up). The agency's \*60 column stays out.
- **\*57 rate:**
  - **The 57 list** (Spelling lists page): one line per worker, the English name then each place (`Avi Cohen = משק ברזלי = בית הדר`). It never reaches the reader, so readings and their cache (D65) are unchanged.
  - **A "57 rate" box on each ticket**, stored as yes/no on the ticket and deleted with the month. The list only pre-ticks it, on a ticket's first check or when its name or place is changed in the form, with a note "On the 57 list: untick it if this is someone else". What the person saved wins: reopening a ticket never re-ticks it, and changing the list never changes checked tickets. So two workers with the same name are kept apart by the person's tick, not by the name.
  - **On the workplace sheet**, a ticked ticket's hours are in their own row, "<name> \*57", below the green total, which counts the regular rows only. The totals sheet's רגיל points at the green total and \*57 sums the \*57 rows: every ticket minute is in exactly one of the two (tested). The names sheet keeps plain names. The workplace PDFs are unchanged.
  - **The month page notes**, as information only: a ready ticket on the 57 list that is not ticked, and one English name in one place that stands for different Hebrew spellings (two people typed alike would share one row; give them different English names).
  - A ticket on the 57 list always comes to the check screen, even with `REVIEW_EVERYTHING=false` (D67).
- **Morning hours:**
  - From a separate source with no tickets. On the month page: choose a workplace (the workplace list's places and the month's own), type the hours as a decimal (37.5, 4.25; a comma works too), Add; each entry is listed with Remove, and entries for one place add up.
  - Stored as whole minutes; a number that is not whole minutes above zero (37.33) is refused, never rounded.
  - Each entry belongs to the place's workplace group, found or created as a ticket's would be (a list spelling is stored under its list name), so a later merge or rename carries it along. A place with only morning hours gets a totals row but no workplace sheet.
  - They fill only the בוקר column: never a workplace sheet, a PDF or the month's summary (which stays ticket hours: regular and \*57). Audited, refused once the month is closing, and deleted with the month.
- **Closing asks for files made after the last change:** the last Excel must come after the last change to the month's tickets, places or morning hours (a removal and a ticket moved to another month count, through the month's own time), and the last PDFs after the last change to its tickets or places. Otherwise: "You changed something after your last download. Download the files again first." The Close window's "download the final files first" box already does this.
- **The 57 list is a list like the others:** kept from month to month, and deleted with the other lists when no month is open (D56).
- **What Tally never stores:** a rate or an amount of money. The person works out pay from the columns.

## D67 · A ticket on the 57 list always waits for a person (Liam)

The plan is to turn `REVIEW_EVERYTHING` off once real months show no unflagged mistakes (PLAN 4, step 7). Then a ticket with no flags is ready without the check screen, and only that screen ticks the 57 box (D66), so a 57-rate worker's hours would land in רגיל. Now a ticket whose English name and place are on the 57 list is saved as `needs_review` with no flags, like `REVIEW_EVERYTHING` does: one click, with the box pre-ticked. A name in doubt has no English name yet, so its flag already brings it to a person.

## D68 · Other tickets, typed in from the scan (Liam)

Some workplaces will always use their own paper tickets, not Tally's. Liam allows "digital ticket entry" in this one form: a scanned paper ticket is always behind it, and a person types it in from the scan. A critic reviewed the plan before it was built.

- **Upload:** a third choice beside Cheaper and Faster, "Other tickets". Nothing is read, so it costs nothing; each page waits as "To type in".
- **The form:** the whole scan beside it; the name in English, the workplace and the 57 box once (an other ticket is one worker at one workplace), then a line per shift: date (DD/MM/YY) and hours. No first-name box and no start or end times, so no end − start = total check.
- **Hours:** 8, 7:30, or a decimal ending in .25, .5 or .75 (a comma works too). Any other decimal is refused: "7.30" is often written for 7:30 but reads as 7 h 18 min.
- **Each shift is a ticket of its own** with the same scan: it joins the month of its date, gets the usual checks (unusual hours, a date in the future or long ago, a possible duplicate, the workplace and name lists, the 57 list's pre-tick) and reaches the Excel like any ticket. The workplace PDF shows the scan once. A scan with shifts in two months is in both months' PDFs, and keeps its image until both are closed.
- **Saving names every shift:** the form sends each shift it can change with the version it saw, and each one removed. A shift added or changed meanwhile is a conflict, never lost. A shift that replaced a duplicate ticket cannot be removed. Removed shifts and shifts in a month being closed are shown, not changed. Remove ticket removes every shift; Read again is refused.
- **Closing a month** waits while an other ticket is not typed in yet: its shifts may belong to this month (made stricter by D69).

## D69 · No month closes while a ticket has no date (Liam)

A ticket whose date could not be read or was typed wrong waits with no date and no month. Closing a month only counted tickets dated in it, so a shift of that month with an unusable date could be deleted with the month without its hours. Now Close refuses while any ticket (not removed, not being read) has no date at all: "1 ticket has no date yet. Fix its date or remove it before closing the month." One forgotten ticket blocks every month until it is fixed or removed; Liam chose that over the risk of missing hours.

Made wider after a review: a ticket whose date is still in doubt (an open date flag) also blocks, whatever date is stored, since a reading can be a month off and the ticket waits outside the right month. A date in a closed month (MONTH_CLOSED) does not block. The refusal links to those tickets.

## D70 · Fixes from a full review before the first demo (Liam)

Four read-only reviewers (money path, code, plan and screens, the home install) found no wrong or double-counted hours in the exports. Fixed:

- **Remove ticket** refuses a ticket that replaced a duplicate: the replaced one is already out, so both copies of the shift would be (as D68 already did for shifts).
- **Read again** clears the 57 tick, and the ticket always comes back to a person afterwards, even with `REVIEW_EVERYTHING=false`, so the 57 box is decided again (D66). The menu says "Read the scan again (costs money)".
- **Morning hours** take whole hours (37, 37.0, 37.00), .5, .25, .50, .75 or 37:30, like other tickets' hours (D68); any other decimal is refused ("7.30" may mean 7:30).
- **Update Tally** saves a copy of the database before it changes it, and deletes the copy once the update has worked; a failed update leaves it in `home\` for Liam. Kept no longer, so nothing of a closed month outlives it (6.4).
- Smaller: removing morning hours asks first; after uploading other tickets, "Type them in now"; an empty month queue says to download the files next; shared helpers instead of copies (the month lock wait, list locks, a worker's row key, dates in the web app).

## D71 · Several slips on one scanned page (Liam)

The agency scans the cut slips up to three to a page on a flatbed, to save time; Tally read one slip per page and silently dropped the others. Now the upload step finds every slip on a page by its corner markers and stores each as its own image and ticket, so reading, checking, the Excel and the PDFs still see one slip per image. Automatic for one slip or several, no setting.

- **Each slip is cut out alone,** everything outside its outline whited out, so a neighbouring or overlapping slip is never read with it. Straightening stays in the reading step, as before.
- **Stacked slips cannot be mixed up.** On a page, a slip's frame must have the printed proportions within 7% (one slip alone keeps the old 25%, which allows for a phone's perspective), so the markers of two neighbouring slips cannot pass for one slip. Each cut-out also whites out the other slips' marker squares, so an overlapping neighbour's marker is never taken for its own. A page whose only slip is known from three markers is kept whole, as before. (A rule refusing a frame with another marker inside it was tried and dropped: a scribbled-out box made it refuse real slips.)
- **A slip that lost one corner marker** (hand-cut, covered) is still found from its other three and cut out; it is flagged `MARKERS_NOT_FOUND` and read whole, as Liam chose: a weaker reading that a person checks, rather than asking for a new scan that a cut-off marker would never fix.
- **Nothing is dropped:** a page with no slip found is kept whole, as before; ink left outside the slips found (a slip with no markers left, another kind of ticket on the same page) becomes one more image, with the slips found whited out so none is read twice. A page that leaves such ink is not trusted: slips stacked deep over each other (about 9 mm or more) can hide markers so that frames are found wrongly, and half-covered markers in what is left can still look like a frame. So every image of that page is stored marked for a person (`-check.jpg`), read without straightening, and flagged `MARKERS_NOT_FOUND`. A stray marker square alone does not count.
- **Ticket numbers:** pageIndex = page × 10 + slip; it only orders tickets and groups the shifts of one scan. A page's tickets are made together, so a restarted split never doubles or skips a slip; which pages are done is read from the stored image names, and a split begun before this version numbers its new slips after its old tickets, so an update in the middle of a split also carries on correctly.
- **A page kept whole is checked too.** A page of slips photographed at an angle is too far off to be cut up, but reading would find one slip in it with its wider limits and miss the rest; if ink is left outside that one slip, the page is marked for a person as above. A single slip photographed at an angle reads as before.
- **What software cannot see:** a slip lying almost exactly under another (showing 5 mm or less) leaves nothing to find. The scanning guidance is to lay slips apart, not overlapping.
- Tested on synthetic pages and on Liam's first real three-to-a-page scan (24 slips, no real image stored): every slip found, none doubled; 8 with a cut-off corner flagged.

## D72 · Reading stays with Claude (Liam)

Liam weighed cheaper ways to read the tickets, as about 1,000 tickets a month cost about $100–150. All three were set aside:

- **OpenAI**, on the agency's ChatGPT Business credits ($20 a seat a month, $80 for its four seats). A second reader to build and maintain, prompts tuned on Claude, accuracy on Hebrew handwriting unknown, and OpenAI says the credits may change or end. To be looked at again only if Claude's prices rise.
- **HandwritingOCR** (a handwriting-to-text service, about $59 for 1,000 pages). Hebrew not confirmed, and it only turns handwriting into text: fields, checks and two agreeing readings would have to be rebuilt around it, and each field crop counts as a page.
- **A model run on the laptop.** Too weak on Hebrew handwriting and too slow without a strong graphics card; the reviewer's time would cost more than it saves.

The cheaper Claude model was already tried and made too many mistakes. The cost lever that stays open is the third reading (D27), decided after the December trial from its own figures.

## D73 · One workplace, several names (Liam, client request)

Some places go by several names, sometimes completely different ones. No new feature was needed: a workplace list line already takes any number of spellings, `משק ברזלי = Golan Farm = Hadar Packing`, and all of them are one place, named on its Excel sheet by the first Hebrew spelling on the line (D36). The Spelling lists page now says so, with that example, and says to start the line with the Hebrew name wanted on the sheet.

- **Fixed while checking:** the reading checks compared spellings, not places. A ticket that fitted two spellings of the same place (common once "Same place" answers add spellings, D45) was asked about as if it could be two places, and two readings that chose different spellings of one place counted as a disagreement. The checks now know which place each spelling belongs to; a look-alike of a _different_ place is still asked. The list the model sees is unchanged, so the reading instructions and saved readings (D65) are too.

## D74 · CI works around GitHub's broken Docker Hub login (Liam)

From 16 December 2026 every CI run failed before any code ran: GitHub's runners come with a Docker Hub login saved under GitHub's own account, Docker Hub rejects it, and Docker stops there instead of downloading anonymously (reported as actions/runner-images #15549). A diagnostic run showed the same download works with that login removed, and from Google's copy of Docker Hub (`mirror.gcr.io`, same image digest). Nothing in the repository was involved: no secrets, no login step.

- **The CI database comes from `mirror.gcr.io`;** every job that downloads images runs `docker logout` first (CI and the deploy). Tally, its Dockerfiles and the home laptop are unchanged.
- **Waiting for GitHub was rejected:** red CI hides real failures, and two merges had already gone in on local tests alone.
- Without a login, Docker Hub limits downloads per address, so the image job may now and then need a re-run. Remove the workaround once GitHub fixes the login.
- **Hidden behind it:** new security advisories since the last green run (27 November). The blocking ones are in libraries pulled in by others, now forced to patched versions: `cross-spawn` 7.1.x under Prisma's tools (command injection on Windows) and `unzipper` 0.12.5 under exceljs (a crafted zip writing outside its folder; Tally never reads Excel files, but the audit cannot know). The moderate and low ones (uuid, glob, minimatch under exceljs and Sentry) do not block and wait for their libraries' own updates.

## D75 · T5.2 · Adding tickets is the main page: choose, then send (Liam)

At the first client session, choosing files in the file picker sent them at once, while Liam and the client were still choosing the speed; had the speed been wrong, the files would have been read, and paid for, at it. Replaces D63's Home layout and top bar.

- **Pages:** `/` is **Add tickets**: what is waiting at the top (each open month with tickets to check, with Open; tickets with no date), then the upload, then the uploads being read. The month cards move to **Months** (`/months`), unchanged. Top bar: Add tickets, Months, Spelling lists. `/upload` leads to `/`. Liam chose upload as the main page: it is what is done most, and the order of the work.
- **Choose, then send:** chosen or dropped files are only listed under "Not sent yet", with size and Remove; a file too large is refused at once. One button sends them and names the speed ("Send 3 files (Cheaper)", "Send 2 files to type in yourself"). The speed stays free; each sent file keeps and shows the speed it went at. Leaving with files not sent, or not arrived, asks first; a file that fails while that question is open keeps the page.
- **Stop sending** puts every file still uploading or waiting back under "Not sent yet". Each send attempt carries a number that Stop clears, checked after every wait, so a stopped file never reaches the server's check and never shows as failed. Once the server is checking a file (a moment), Stop no longer reaches it. If a stopped file had arrived anyway, sending it again gets "already uploaded", never a second reading.
- **No Cancel after sending (Liam).** Reading runs four uploads at a time and a Cheaper one holds its place for its whole batch, so a fifth file can wait unread for an hour; but a Cancel needs a new server action racing the worker, and the confirm step prevents most mistakes. The undo after reading stays Remove ticket.
- **Prices:** Cheaper shows about 10 cents a ticket (Liam; measured 9 cents on 12 tickets, D65, and about 5 on the first client upload of 24). After sending, a file shows its pages and "up to" four tickets a page (a slip is a quarter of A4, D32, D71), with no dollar amount (Liam): the slips are found only when the worker splits the pages.
- **Left out:** thumbnails (a PDF library in the browser, Liam: no), a page count before sending (the same library), Remove all.

## D76 · T5.3 · Tally tells its own tickets from other tickets (Liam)

The first real month's scans mixed Tally slips with other kinds of ticket, and the person uploading had to sort them first for D68's "Other tickets" choice. Now the upload page has only Cheaper and Faster, and each page tells: where the corner markers find a Tally slip it is read, and what is left is kept for a person to type in, never read, at no cost. Replaces D68's upload choice and D71's "read what is left"; D68's typing form is unchanged.

- **A Tally slip is one the marker search finds:** four markers, or three at a right angle in the printed proportions (a torn or cut corner, common on the real scans). A slip found from three markers is read and flagged, as D71 decided.
- **Not a Tally slip:** a page where none is found becomes one ticket to type in, the page as scanned; on a page with slips, the ink left outside them becomes one ticket to type in, the slips found whited out. Such a page's slips are still read and checked, as D71. This holds for every way a slip is found, also a slip known from three markers alone and a phone photo found with wider limits (a reviewer's catch: there the other ticket was read as part of the slip's page and its hours could be missed).
- **Accepted by Liam:** a real Tally slip that lost two or more markers, or whose markers are cut off by more than half, is typed in by hand, so it skips the end − start = total check of a read slip. A person still enters and confirms every value, so nothing unchecked reaches an export. A blank page (a two-sided scan's back) becomes a ticket to remove: dropping a page silently is worse.
- **The scanner's dark edge line** is whited out before the markers are looked for, so a slip cut off at the very top of the scan keeps its markers apart from the line. Only unbroken dark runs a quarter of the page long, near an edge, are whited out; a marker beside one (a photo on a dark table) is kept. A scan turned by a degree or more makes the line too slanted to count, and is no worse than before.
- **Rare the other way:** another ticket with three marker-sized blots lined up exactly like a slip's markers is read (about 10 cents), always flagged for a person, never verified by itself.
- **Left out for now (Liam):** a "this is a Tally ticket, read it" button on a ticket to type in. Added if Tally slips are often missed.
- Tested on synthetic pages and on a real 9-page scan of the trial month (no real image stored): 24 slips on 8 pages read, many with a cut-off corner; the one foreign time card kept to type in.

## D77 · T5.4 · No mixed pages: Tally tickets apart from other tickets (Liam)

D76 read a page's Tally slips and kept what was left beside them to type in. A page holding a Tally slip and other tickets was therefore half read and half typed, and hours on a small other ticket that left little ink could be missed. Liam chose one rule a person can follow: Tally tickets together, up to 4 to a page, and every other ticket on a page of its own.

- **A mixed page is refused:** where Tally slips are found by all four markers, as a flatbed scan gives them, and ink is left beside them, nothing on the page is read or kept, and the Add tickets page names the page to scan again. Nothing is paid for it. Replaces D76's "what is left beside the slips is typed in" and D71's "check every slip of that page" for such pages.
- **The limit is unchanged** (Liam: a change in sensitivity felt risky now): a page counts as mixed when more than 100 mm² of ink is left outside the slips and a 5 mm margin around them. Ink on the Tally slip's own paper, outside its corner markers, is part of the slip. The ink beside each page's slips is noted on its upload (`inkMm2`, never shown), so after the first real months the limit can be set from real numbers. Too sensitive only costs a rescan; never a wrong number.
- **How ink is measured was fixed** (a stress test on about 250 synthetic pages, before the first use): it was counted after the contrast stretch used to find markers, which on a page of two or more slips hid a sticky note's paper and thin pen, so most sticky notes beside slips went unnoticed and their hours would be lost. Ink is now measured on the scan as it is: anything darker than three quarters of the paper's brightness, or coloured (a sticky note, blue pen). On the real 6.12 scan nothing changed (0–35 mm² beside the slips); in the stress set 40 missed other tickets are now caught, 10 pages wrongly refused are now read, and no page of Tally slips alone is newly refused.
- **Still possible:** an other ticket that leaves under 100 mm² of ink beside Tally slips (a one-line note on white paper, a faded receipt) is not noticed: clean pages reach 90 mm² (punch holes, a staple, a tick), so no limit tells them apart. The rule on the Upload page is the guard.
- **The back of a two-sided scan is never read** (same stress test): its slips show through faintly, and the stretch made them look printed, so they could be read a second time. A marker must now be darker than 60% of the paper's brightness on the scan as it is; such a page goes to be typed in or removed, like a blank page.
- **Rejected: a cropping tool** for the person to cut each ticket out of a page. More to learn and more to get wrong than scanning apart, which the agency already did by hand during the trial.
- **One ticket per page for everything** was weighed and rejected: Tally tickets four to a page save most of the scanning time, and are already found safely (D71).
- **A refused page cannot be forgotten quietly** (from the code review): the message also names a damaged Tally ticket as a cause, since a slip whose markers are not found counts as something else; an upload with pages not read is not counted as fully read; closing a month warns while any scanned page was not read; and an upload whose every page was refused is kept 45 days, not a week, since its notice is all that says to rescan.
- **Never refused where a rescan cannot help** (from an end-to-end test): a printed time card alone, whose letters were taken for three markers, and a phone photo of a slip on a table, whose table counts as ink, would be refused on every rescan, so their hours could never be entered. A page whose slips are only guessed from three marks, or whose edge is mostly covered (a photo's table, a lid), keeps D76's way: the slip is read and flagged, the rest waits to be typed in or removed.
- **The notice goes when the person says so:** "I added the new scan" under the notice clears it, and the close warning with it. Tally cannot tell by itself that a new scan holds the same page.

## D78 · Workplaces by their list name, in Hebrew (Liam)

The month's Excel named each workplace sheet as the place was first written: the shift leader's spelling, often in English, kept from the first ticket even after the list gave the place its Hebrew name.

- **The workplace list's name wins, everywhere:** the sheet tab, the totals sheet, the removed sheet, the workplace PDF file names, the month page and the morning hours. A place written as any spelling on a list line (compared as grouping compares names) shows as that line's name, which is its first Hebrew spelling (D36): `zoot = canta = קנטה = זוט` is קנטה. The Lists page says so. It wins even over the name picked in a "same place?" answer (Liam).
- **Worked out when shown, not stored:** each download follows the list as it is, so a place added or corrected on the list is renamed on the next download, this month included. Tally never opens a file already downloaded; a new download replaces it.
- **Not on the list, not guessed:** a new place keeps the name as written, in whichever language, and is asked about as before (WORKPLACE_NOT_ON_LIST). A misspelling that matches no list spelling is not matched by similarity; a person corrects it. A spelling two list lines share keeps its written name.
- **Two places, one name** (from the plan critic): a place first written "Zoot" and, after the list gained `קנטה = Zoot`, a new place "קנטה" would both show as קנטה, two sheets of one name. Tally asks a person "same place?" about them, as for similar names, and never joins them by itself (D50); saving the workplace list asks at once for every open month. Their tickets wait for the answer, so no file is made with two such sheets unasked. Called different places, they stay "קנטה" and "קנטה (2)", numbered alike in the Excel and the ZIP.
- **Morning hours** typed for קנטה join the place shown as קנטה, not a new empty one.
- **The "same place?" buttons name the result:** where keeping either side ends in the same name (the list's), there is one button, "Same place, named קנטה"; otherwise "Same place, keep the name …" shows the name the place will really have. The merge and the buttons use one rule, so they cannot disagree. A merge now finds a list line by its spellings compared as grouping compares them, not letter for letter.
- **From the code review:** a "same place" answer that adds a spelling to the list also asks every other open month, since the list is shared. Whatever the reason a question was not asked yet (a busy month, an interrupted save), the download itself refuses while two places with ready tickets show one name and nobody called them different, and says what to do. Morning hours typed for a name two places share are refused rather than given to one of them. A spelling on two list lines counts as on none, for the names and for the buttons alike.
- **From the second review:** a place holding only morning hours (typed before the list knew its name) counts too: the list giving it another place's name raises the same question, so its hours can join that place and new morning hours are never refused with no question to answer.

## D79 · Ticket boxes the agency names, and no typed morning hours (Liam)

Liam learned that morning hours have paper tickets too (Tally's or the workplace's own), so D66's typed morning hours, the one exception to "every hour has a ticket", were not needed. He also wanted the agency to add such boxes itself rather than ask for each one. A critic reviewed the plan before it was built.

- **Ticket boxes, made on the Settings page:** each has a name on the ticket ("57 rate", "Morning"), an Excel column heading (`*57`, `בוקר`) and its own list, written like the 57 list was (`Avi Cohen = משק ברזלי`). The 57 tick became the first box; Morning was added; the agency can add more (at most 10), rename them, or delete one no ticket uses. Never a rate or an amount: a box is a label and a column.
- **One box per ticket, at most** (Liam). A ticket's hours are in exactly one column: רגיל, or its box's. Another ticket (D68) has one box for all its shifts, as it had one 57 tick.
- **The lists only bring a ticket to a person** (Liam): a ticket whose worker and place are on any box's list always waits to be checked (D67 for every box), with the box ticked and a note by it. On two lists, none is ticked and the note names both; the person picks. What a person saved wins: a list change never changes a saved ticket. The month page notes a ready ticket that is on a box's list but not ticked with it, with a link to open it.
- **In the Excel:** the totals sheet is מקום עבודה | רגיל | a column per box, in the order the boxes were made (בוקר before `*57`, as before). On a workplace sheet each box's rows, "<name> <heading>", follow the green total, box after box; each box's totals cell sums only its own rows. A typed heading is escaped like any text (6.2). Any box change asks Close for a new download, since the columns changed.
- **Deleting a box** is refused while any ticket uses it, removed tickets included (their hours would move to רגיל unseen), and says how many. A save naming a box deleted meanwhile is refused with "reload the ticket"; the save and the deletion wait for each other, so neither half-happens.
- **Box lists hold workers' names**, so they are deleted with the other lists when the last month closes (5.4, D42); the boxes themselves stay.
- **The Settings page** replaces the Workplaces and Spelling lists pages: the spelling lists and the ticket boxes. A month's "same place?" questions and its workplace table moved to that month's page (Liam: they are about the month). Old links lead to Settings and to the months.
- **The update** moves the 57 list and ticks into the 57 box in one transaction, and stops rather than delete any typed morning hours it finds (none were expected).

## D80 · Reading model: Claude Opus 5.6, not tested first (Liam)

- **Change:** `EXTRACTOR_MODEL` now defaults to `claude-opus-5-6` (was `claude-opus-5-5`, D20). Effort, prompts, batch mode and the price per token are unchanged.
- **Not graded first.** A 45-ticket run against the Phase 0 truth file was ready (about $4) and Liam skipped it: he sees the risk as small and will judge it with the agency employee. Gate G0 (D38) was passed with 5.5, not 5.6, and the measured cost per ticket is 5.5's.
- **Going back:** set `EXTRACTOR_MODEL=claude-opus-5-5` (on the home laptop, in `home\tally.env`, then Update Tally).
- **A new way to fail:** 5.6 can stop with `schema_enforcement_failed`. Such an answer is thrown away and the ticket counts as a failed reading, even if part of it looks usable.

## D81 · Code cleanup: what was removed (Liam)

A cleanup with no change in behaviour, before the January trial. Two things went that earlier decisions mention:

- **Prompt versions v1 to v3** are no longer in the folder; v4 is the one in use. The rule stands that a prompt is never edited, only replaced by a new version. A stored reading names its version, and git keeps the old texts.
- **The web app's `/template` page**, which nothing linked to. The ticket PDF is still printed from the app and by `pnpm ticket:pdf`.

Left in place: the code that finishes an upload split before D71 or sent as "another ticket" before D76, until someone has checked that the home laptop holds no such upload.

## D82 · Bugs found after the cleanup, and their fixes

A bug hunt over the code after D81. Each fix has a test that fails on the old code.

- **A download waits for a change being saved.** The Excel or the PDFs, made while a ticket was half saved, could miss that ticket while its change looked older than the download; Close then accepted the month and deleted those hours. A download's time is now taken while no change to the month is under way.
- **A batch already sent is never dropped for a lost connection.** One failed question about it, or a results download cut off, sent (and paid for) a second batch, and an outage of about 40 seconds marked every ticket "type it in". Tally now keeps asking about the same batch, for up to a day of failed tries. D43's "paid twice" remains for a worker that stops in the middle of a batch, and for a connection lost in the moment a batch is being sent.
- **One job at a time per upload.** After the laptop sleeps, the queue takes a reading job for dead and starts it again while the first is still running: both read, and both were paid. The second now waits and finds the work done.
- **What fails every ticket alike stops the reading, not the tickets:** no internet, no credit, a spending or rate limit, an overloaded service, a missing permission or model, as a refused key already did. The tickets wait to be read instead of all going to a person to type in. No new reading starts after such an error, and the job ends only when those under way have.
- **An upload whose job is gone is taken up again**, every hour and when the worker starts. Before, its tickets waited forever and no month could close. Kept answers are not paid for again, also when a name or place was added to the lists in between: they are checked against the lists of now, and a match that has left the list settles nothing. After adding credit, reading goes on by itself within the hour.
- **A file gone from storage before it was split** is reported as pages to scan again. It would have waited forever, with the same effect on closing. The notice stays until a person settles it, and the same file can be uploaded again. No month closes while pages could not be opened: their hours may be in it. Pressing "I added the new scan" settles it.
- **A removed ticket in no month is deleted 60 days after it was removed** (Q22), with its scan: one with no date, or with a date misread as a month Tally never had. Nothing deleted it before.
- **A place spelling on two list lines is asked about** when a ticket is read ("Is this X or Y?"), where the last line used to win silently; D78 already treated it so elsewhere. For ticket boxes such a spelling counts for both places, so a person sees the box ticked and decides, where only the first line counted before.

Known and left: several sleeps during one batch can hold up other uploads until it ends; a ticket sent to be read again whose job was lost is read at its upload's speed; a download made in the instant a box is renamed can carry the old heading. A ticket that always times out would keep its upload waiting. `pnpm poc`, which does not retry, now loses its run to a lost connection. None loses hours. Update Tally when nothing is being read: a half-read upload is paid for once more, as kept answers are now looked up differently.
