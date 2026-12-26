# Tests

**See also [`MANUAL.md`](MANUAL.md)** — the checks a machine cannot make: a real
device, a real network, a real Supabase project, and a person who can tell
whether a photograph shows the right panel. That file is the dry run's
checklist; this one is what runs without anybody watching.

Hundred-and-forty-two suites, no framework. Thirteen need a running server; hundred-and-twenty-nine do not.
**Check each suite's exit status, not its output**: a `for` loop over
them reports the status of the loop.

**To run everything: `bash tests/run-all.sh`.** It builds, starts the two
deployments the browser suites need between them, runs all fifty-eight, and
prints the measured assertion count for each. Each suite's own section below
still gives the single command for running it alone, which is what you want
while working on one; the runner exists because assembling all fifty-eight by
hand from those sections is how three of the browser rows in the table below
drifted from what the suites actually assert without anybody noticing. **The
numbers in that table are measured, never remembered** — paste them from a run.

```bash
bash tests/run-all.sh              # everything: build, servers, 58 suites
bash tests/run-all.sh --source     # the 45 that need no server; seconds
bash tests/run-all.sh --no-build   # browser suites against the existing .next
```

Never rebuild `.next` while a browser suite is running against it. The suite
starts failing on half-written chunks and the failures look exactly like real
ones; the runner builds before it starts anything for that reason.

All run with plain `node` except `sharepoint.test.mjs`, `merge.test.mjs`,
`figures.test.mjs`, `attendance.test.mjs`, `attendanceregister.test.mjs`,
`isf.test.mjs` and several others (see `NEEDS_ALIAS` in
`suite-table.test.mjs` for the full, current list — it is longer than this
sentence, and that list is what actually drives the runner, so it is the one
to trust), which need the alias loader so they can import the app's real
modules:

```
node --import ./tests/alias.mjs tests/sharepoint.test.mjs
```

`graph.test.mjs` needs a second flag on top of that — `GraphError`'s
constructor uses TS parameter properties, which Node's type-stripping alone
cannot erase:

```
node --experimental-transform-types --import ./tests/alias.mjs tests/graph.test.mjs
```

| Suite | Needs a server | Assertions run |
|---|---|---|
| `risk-matrix.test.mjs` | no | 49 |
| `capture.test.mjs` | no | 47 |
| `scope.test.mjs` | no | 48 |
| `dashboard-hierarchy.test.mjs` | no | 8 |
| `carryforward.test.mjs` | no | 60 |
| `crosswalk.test.mjs` | no | 13 |
| `faor-import.test.mjs` | no | 28 |
| `faor-import-other-disciplines.test.mjs` | no | 26 |
| `import-site-report.test.mjs` | no | 22 |
| `sync-coverage.test.mjs` | no | 27 |
| `review.test.mjs` | no | 26 |
| `reviewcompliance.test.mjs` | no | 7 |
| `syncwatermark.test.mjs` | no | 14 |
| `tablet.test.mjs` | no | 48 |
| `channels.test.mjs` | no | 9 |
| `standards-evidence.test.mjs` | no | 10 |
| `issues-delete.test.mjs` | no | 5 |
| `raise-type-tags.test.mjs` | no | 4 |
| `reference.test.mjs` | no | 25 |
| `checkresult.test.mjs` | no | 24 |
| `checkresults.test.mjs` | no | 26 |
| `reportpolish.test.mjs` | no | 31 |
| `exportall.test.mjs` | no | 14 |
| `channel-counts.test.mjs` | no | 11 |
| `refresh.test.mjs` | no | 10 |
| `portals.test.mjs` | no | 33 |
| `reset.test.mjs` | no | 21 |
| `reset-sync.test.mjs` | no | 13 |
| `formssync.test.mjs` | no | 16 |
| `completion.test.mjs` | no | 22 |
| `location.test.mjs` | no | 49 |
| `followup.test.mjs` | no | 74 |
| `systems.test.mjs` | no | 98 |
| `register-review.test.mjs` | no | 24 |
| `reports.test.mjs` | no | 22 |
| `ppe.test.mjs` | no | 53 |
| `progress-restore.test.mjs` | no | 23 |
| `siteaccess.test.mjs` | no | 58 |
| `formshub.test.mjs` | no | 45 |
| `attendanceregister.test.mjs` | no | 66 |
| `suite-table.test.mjs` | no | 5 |
| `reviewfields.test.mjs` | no | 20 |
| `review-risk-fields.test.mjs` | no | 49 |
| `review-table-v2.test.mjs` | no | 112 |
| `reviewreport.test.mjs` | no | 77 |
| `reportmodel.test.mjs` | no | 45 |
| `reporttext.test.mjs` | no | 26 |
| `triage.test.mjs` | no | 81 |
| `triagecombine.test.mjs` | no | 58 |
| `dashboardsplit.test.mjs` | no | 5 |
| `walkphotos.test.mjs` | no | 9 |
| `triagefilters.test.mjs` | no | 8 |
| `byteselsewhere.test.mjs` | no | 8 |
| `refnumbers.test.mjs` | no | 25 |
| `triage-voice.test.mjs` | no | 23 |
| `evidence-edit.test.mjs` | no | 9 |
| `standard-evidence.test.mjs` | no | 31 |
| `mobile-triage.test.mjs` | no | 11 |
| `dedupe.test.mjs` | no | 33 |
| `photolibrary.test.mjs` | no | 19 |
| `standardsmatrix.test.mjs` | no | 17 |
| `reviewlayout.test.mjs` | no | 8 |
| `reviewsavestate.test.mjs` | no | 14 |
| `reviewpanelcontent.test.mjs` | no | 14 |
| `reviewaiassist.test.mjs` | no | 21 |
| `reviewbulkai.test.mjs` | no | 25 |
| `evidence-review.test.mjs` | no | 68 |
| `evidencepending.test.mjs` | no | 31 |
| `evidencestatus.test.mjs` | no | 23 |
| `evidenceverdict.test.mjs` | no | 10 |
| `photoview.test.mjs` | no | 25 |
| `people.test.mjs` | no | 36 |
| `audits.test.mjs` | no | 22 |
| `voice.test.mjs` | no | 48 |
| `sites.test.mjs` | no | 42 |
| `photos.test.mjs` | no | 113 |
| `hazards.test.mjs` | no | 122 |
| `hazardpromotion.test.mjs` | no | 35 |
| `auditdates.test.mjs` | no | 20 |
| `relinkphoto.test.mjs` | no | 16 |
| `erm-matrix.test.mjs` | no | 80 |
| `sharepoint.test.mjs` | no | 428 |
| `graph.test.mjs` | no | 16 |
| `activity.test.mjs` | no | 34 |
| `assets.test.mjs` | no | 21 |
| `checkscreen.test.mjs` | no | 63 |
| `checktabs-a11y.test.mjs` | no | 15 |
| `checksfilter.test.mjs` | no | 3 |
| `cleanup.test.mjs` | no | 22 |
| `filterbar.test.mjs` | no | 17 |
| `filterbar-aria.test.mjs` | no | 5 |
| `filterpopover-a11y.test.mjs` | no | 10 |
| `dataloss.test.mjs` | no | 17 |
| `merge.test.mjs` | no | 89 |
| `figures.test.mjs` | no | 7 |
| `fieldacsatab.test.mjs` | no | 17 |
| `field-search-prominence.test.mjs` | no | 6 |
| `home.test.mjs` | no | 58 |
| `adhoc.test.mjs` | no | 80 |
| `compliancefinding.test.mjs` | no | 16 |
| `raisefinding.test.mjs` | no | 25 |
| `raisefinding-chooser.test.mjs` | no | 6 |
| `findings-mobile-nav.test.mjs` | no | 10 |
| `findings-toolbar-hierarchy.test.mjs` | no | 7 |
| `isf.test.mjs` | no | 92 |
| `interviews.test.mjs` | no | 97 |
| `attendance.test.mjs` | no | 117 |
| `diary.test.mjs` | no | 71 |
| `evidence.test.mjs` | no | 80 |
| `toolbox.test.mjs` | no | 35 |
| `incident.test.mjs` | no | 41 |
| `import-pack.test.mjs` | no | 65 |
| `ortia-v3-pack.test.mjs` | no | 84 |
| `sheet.test.mjs` | no | 17 |
| `exports.test.mjs` | no | 68 |
| `field-wide-detail.test.mjs` | no | 15 |
| `fieldobservation-display.test.mjs` | no | 6 |
| `findings-inspection-link.test.mjs` | no | 19 |
| `summary-discipline-coverage.test.mjs` | no | 5 |
| `topbar-refresh.test.mjs` | no | 4 |
| `audit-tab.test.mjs` | no | 26 |
| `workspace.test.mjs` | no | 26 |
| `howtoask.test.mjs` | no | 24 |
| `addsheet.test.mjs` | no | 24 |
| `evidencedisplay.test.mjs` | no | 25 |
| `evidenceimport.test.mjs` | no | 17 |
| `walkscreen.test.mjs` | no | 31 |
| `issuesscreen.test.mjs` | no | 26 |
| `librarescreen.test.mjs` | no | 32 |
| `e2e.js` | yes | 24 |
| `robustness.js` | yes | 53 |
| `exports.js` | yes | 32 |
| `ai.js` | yes, two of them | 27 |
| `persite.js` | yes | 45 |
| `vision.js` | starts its own | 23 |
| `record.js` | starts its own | 14 |
| `flow.js` | yes | 50 |
| `offline.js` | yes | 19 |
| `team.js` | yes | 15 |
| `preflight.js` | yes | 18 |
| `shared.js` | starts its own | 64 |
| `a11y.js` | yes | 156 |

**5,212 assertions in total**, every count above verified by running the suite,
not by remembering what it used to be. Two in this table were wrong the first
time that was done; **eight more had gone stale by 2026-09-10, one suite was
missing from the table entirely, and the total was understated by 223** —
because the count that produced it skipped four rows whose format it did not
expect (`a11y.js` and `e2e.js` carry digits; `ai.js` answers the server column
"yes, two of them"). Every one of those drifts read as though somebody had
checked.

That is why `suite-table.test.mjs` now runs the source suites and reads their
own PASS counts back against this table, sums the rows against the stated total,
and requires a row for every suite including itself. The browser rows stay
hand-verified — starting thirteen servers to count PASS lines would fail for
reasons that have nothing to do with the table — and the suite says so rather
than implying otherwise. A number in a README nobody re-derives is a number that
drifts, and this one is quoted in every pull request.

## `risk-matrix.test.mjs`

Bands all 25 cells of the ACSA B170 001M matrix against an independently written
table and asserts the 6 / 12 / 7 Red / Amber / Green split. **Run it after any
edit to `src/lib/risk.ts`** — it exists to stop the matrix being quietly
"simplified" to I/II/III, which it is not.

```bash
node tests/risk-matrix.test.mjs
```

## `capture.test.mjs`

Guards that voice, photo and evidence-file capture stay real. Before it
existed, "Voice note" flipped a boolean and wrote `a?.IO[0]?.finding` — the
first issue option from the Answer Library — into the auditor's observation
as though it had been dictated on site, with a fixed `durationSec: 14`;
"Photo" wrote a filename and no image; field mode used a generated colour
swatch. None of it was visible on screen, and all of it would have reached an
ACSA report as evidence. Part 6 holds `FileButton`/`FileRow` (the general-
format multi-file attachment, added 30 Sep 2026) to the same standard: no
`accept="image/*"` narrowing it to photographs, a real `file.size`/`file.type`
rather than a placeholder, and the attachment strip actually renders
`kind: "file"` rather than silently dropping it.

Like `risk-matrix.test.mjs` it reads the source rather than running it, because
the fabrication was in what the code *said*. **Run it after any edit to
`src/lib/media.ts`, `src/components/Capture.tsx`, `CheckDetail.tsx` or field
mode.**

```bash
node tests/capture.test.mjs
```

It asserts, in five parts: the fabricated strings and durations are gone from
both capture surfaces; `getUserMedia` and `MediaRecorder` are genuinely used and
the stream is released; an empty transcript stays empty; blobs live under their
own IndexedDB keys and never inside the persisted store; and records made before
capture worked are marked unavailable rather than deleted.

## `scope.test.mjs`

Guards that an audit belongs to one entity on one visit. Before the store was
re-keyed, `responses` was keyed by checkId alone and `verifications` by pf
alone, with no entity or visit in persisted state at all: capturing at King
Shaka and switching to O.R. Tambo showed King Shaka's answers, and September
overwrote March. The app held one cell of a sixty-cell grid and said nothing.

```bash
node tests/scope.test.mjs
```

Six parts: the scope key is the entity and visit together and captured data
lives under it; every write goes through the one scoped helper; no screen reads
the store's raw slices; nothing is hardcoded to one site (owners, the cycle
strip, export filenames); the scope is actually selectable in the shell; and the
v5 migration files pre-scope data rather than dropping it.

## `filterbar.test.mjs`

Guards the shared filter disclosure (`src/components/ui/FilterBar.tsx`) against
the one mistake it cannot make on its own but the four screens that wire it
could: a copy-pasted `onChange` quietly resetting a neighbouring axis instead
of its own. "Show all statuses" clearing the discipline filter too, or vice
versa, would still type-check and still render — the only way to notice is
clearing one filter and watching a different one change.

```bash
node tests/filterbar.test.mjs
```

Four parts: `ChipRow` calls exactly `group.onChange(o.key)` with no second
prop it could reach into; Capture, Review, Closure and Forms each wire their
groups to a *different* `useState` setter per axis, never a shared one, and
none of those setters is a store action that could write a record — clearing
a filter stays read-only; and Forms tells "no forms recorded yet" apart from
"nothing survives the filter", two different facts that used to share one
message even with real records one tap away behind a filter.

## `carryforward.test.mjs`

Guards that what an earlier visit left open reaches the next one. Closure read
one static file — the 23 March 2025 findings — and nothing else; a finding
raised in this app, rated Red, with an owner and a due date, became a row in a
list and then nothing. The shell drew a three-year cycle across every screen
while the cycle was not implemented.

```bash
node --import ./tests/alias.mjs tests/carryforward.test.mjs
```

Five parts: seeded and carried items are the same shape and keyed so old
verifications still resolve; only earlier visits can leave something
outstanding and a closed finding stops carrying; an unagreed rating carries as
"Not audited" rather than becoming a decision by surviving; closure reads the
real list and closing an item closes the finding behind it; and no visit label
or site name is hardcoded into the screen.

A sixth part guards the timeline — every carried item's life across every
visit, drawn as a shape. **A blank cell is the defect it exists for.** A visit
at which the entity was not audited reads, if it is left empty, as *nothing was
wrong*; it means the opposite. On the data we hold, two of King Shaka's six
visits are `skipped`, so two of six cells on every carried finding are exactly
this case. So: `timelineFor` gives every visit a cell where `historyFor`
deliberately drops the empty ones (a narrative and a shape want opposite
things, and both are in the file, documented); a skipped visit is checked
*before* the item's own dates, because nobody attended it whenever it fell; it
renders as hatching and says "NOT AUDITED" to a screen reader; and a visit that
happened with nothing recorded is `carried`, which is a worse fact than either
and the one an ageing figure counts.

It also guards two things that are easy to get subtly wrong. The lifecycle
palette is not the rating palette — `--bad` and `--warn` mean Unacceptable and
Tolerable everywhere in this product, and a closed finding is not "green"
— so `repeat` is the only state allowed a band colour. And `visitsSurvived()`
must agree with `visitsOpen()`: it excludes skipped visits (nobody was there,
so nothing was survived) and the visit being decided now (an item is not shown
as having survived the meeting it is sitting in). Two figures counting one
thing differently on one screen is how a screen stops being believed.

A seventh part RUNS the mechanism instead of reading it — the one reason this
suite now needs the alias loader. `RaiseFindingSheet.tsx` (see
`raisefinding.test.mjs`) and the walk screen's own promote-an-observation flow
both raise a finding with `checkId: null`, and `outstandingFor()`/
`fromCarried()` are called directly against a constructed Finding in exactly
that shape, never a reimplementation of their logic: a checkless finding
raised on an earlier visit carries into a later one; a check-raised finding
right beside it carries identically, proving `checkId` is not a filter; a
closed finding and one raised on the later visit itself both correctly do
not carry; and the carried row's discipline/asset system and `findingId`
come through untouched. Entering through `@/lib/store` first, ahead of
`@/lib/carryforward`, is deliberate — see the comment at the top of the file
for the circular-import ordering it works around under Node's ESM loader
(not a production bug; the app builds through webpack, which resolves the
same cycle without hitting this).

## `isf.test.mjs`

Guards the Immediate Safety Finding — TK-003 form 1 on the tablet, and the only
record here where being wrong can mean somebody is hurt and nobody was told.

```bash
node tests/isf.test.mjs
```

SWP-07 sets the sequence: stop, make safe only if it can be done without risk,
notify the ACSA site representative VERBALLY AT ONCE, complete the form, issue
written notification THE SAME DAY. The scope of work says it from ACSA's side
too — "all safety related findings picked up during the audit must be reported
immediately". Every rule below comes from one of those sentences.

Seven parts, four of them executed rather than read, because each is a rule a
plausible refactor could quietly invert:

**Verbal means verbal.** A WhatsApp does not discharge "notify verbally at
once". The method is still recorded — what happened is worth knowing — but a
finding notified only by message stays at `raised`, which is the state the
register shouts about.

**The clock before it is read.** `now` is 0 until the device's clock is known.
An unissued notice must read `unknown`, not `late`. This was a real bug, caught
before it shipped: the overdue badge appeared on the first frame and vanished on
the second, which is worse than never appearing because somebody saw it and
watched it go.

**Closed wins.** An escort can make an area safe before anybody writes
anything. A register that still called that `raised` would be chasing a risk
that no longer exists.

**The notice is honest.** It states what is unknown instead of omitting it —
a notice that silently drops the immediate action reads as though none was
taken, and it goes to the client under TPJV's name. It also says plainly that
it does not replace the verbal notification.

**One field to raise it.** Source-read. The person raising this is standing in
front of the thing; a form demanding every field first is a form filled in that
evening from memory, with times that are fiction.

**The record cannot be renamed.** `id` and `entity` are stripped from every
patch. `raisedAt` is deliberately NOT — Sarel's 1 October field list asked for
an editable date and time, same reasoning as the PPE check's: a finding
phoned in and typed up later needs its own real raise time, not whatever the
tablet said when someone got round to the form.

**Scoped by entity, not by visit.** An ISF the last visit left open is exactly
what the next team walking into that airport needs to see.

**The risk assessment reuses one instrument, not a second one.** Severity,
likelihood, root cause and mitigating actions go through the same
`RecordActions` component and B170 001M vocabulary Findings and Hazards use —
`RatingPicker`'s grid, `ROOT_CAUSES` chips, the same `MitigationAction` shape.
The type's own doc comment was rewritten rather than quietly contradicted:
this still is not a Finding — nothing here feeds year-on-year comparison, and
`ratingConfirmed`/`actionStatus` belong to this record alone — but it now
also captures the same risk-assessment vocabulary for its own purposes.

**The authorised signature attests to the substance, not the paperwork
around it.** `ISF_SIGNED_FIELDS` is the finding itself — description,
location, discipline, asset system, impact, root cause, severity,
likelihood. Changing any of it clears the mark, the same rule every other
signature in this app follows. Marking the written notice issued, naming who
was notified, or closing the finding do NOT — those move after signing as a
matter of course, and a signature that cleared every time somebody ticked a
procedural box afterwards would read as permanently unsigned.

## `interviews.test.mjs`

Guards the interview record — who TPJV spoke to, when and where.

```bash
node tests/interviews.test.mjs
```

**Rebuilt 28 September 2026.** The first version guarded statements linked to
check-points, a verbatim-or-summary mark and a citability verdict — this
suite's own earlier revision said "the only record in the app whose subject is
a named person rather than an asset" and guarded that carefully. Sarel,
watching the live screen: "this is too formal, we just need a record of who we
interview on which day, what the location was, from and to. and space for
their signature and an approval at the end to close of the record of the days
interviews." The suite was rebuilt to guard THAT instead, shaped like
`attendance.test.mjs` because the record now answers the same kind of
question.

Twelve parts, most executed against the real module:

**One day, one record.** `openInterviewDay` opens or returns; the screen has
no control that could ask for a second register for the same date — the same
quiet failure attendance guards against, guarded the same way.

**A signature signs a statement, and the times are not part of it.** Name,
role, location — patch any of those and the mark is cleared, asserted in both
directions: ending an interview hours later must not wipe a signature given at
the time.

**The day closes on an approval, not a tally.** `dayCanClose` refuses while
anybody is still running or nothing is recorded. It does **not** require every
entry to be signed — a person who declined to sign is still an honest record
of the day, and refusing to close over that would make the approval lie about
what happened rather than attest to it.

**References are never reused**, for entries and for the closing approval
alike. Deleting `S01` does not free `S01`.

**The clock before it is read.** Same class of bug as the ISF overdue badge:
`now` is 0 until the device's clock is known, and a running interview reports
no duration rather than fifty-six years.

**Testimony is nowhere in the composed record.** The suite greps the output of
`dayText` for the vocabulary of the old model — `BEARS ON`, `VERBATIM`,
`SUMMARY`, "citab" — and fails if any of it comes back. A record that proves a
conversation happened must not quietly grow an opinion about what was said in
it.

**Off the nav bar, but not nameless.** Same reasoning as before: the bar
already costs a swipe at eight entries, and `OFF_NAV` gives the screen a real
heading in the shell's `h1`.

## `attendance.test.mjs`

Guards site attendance and the daily diary — TK-003 form 2 — and the first
record in this app that carries somebody's **signature**.

```bash
node tests/attendance.test.mjs
```

Twelve parts. Two things make it unlike the other project-evidence registers.

**One day, one record.** `openSiteDay` opens or returns; there is no control on
the screen that can ask for a second register for the same date. Two registers
for one day is the quietest failure in this build — each looks complete,
neither says the other exists, and the one that gets exported is the one that
is wrong. The day's `date` is also unpatchable, because moving it either
collides with a real day or silently re-files four people's attendance onto a
day nobody was there.

**The date is a local calendar day.** `YYYY-MM-DD`, built by hand. A single
`toISOString()` converts to UTC first, which in South Africa files a 01:30
arrival under the previous day — and an attendance register that disagrees with
the escort's log about which day somebody was on site is worse than none. The
assertion reads the function's body, not the file: the module names
`toISOString` in a comment to explain why it does not use it.

**A signature signs a statement, and the times are not part of it.** The person
puts their mark on *this is who I am, who I work for, what I do, and my airside
induction is confirmed with this reference*. `SIGNED_FIELDS` is that list;
patching any of it clears the mark. Arrival and departure are deliberately
outside it, and the suite asserts that in **both** directions — because
clearing every signature when somebody is signed out at five o'clock would
leave the register unsigned exactly when a reader comes to it.

**A typed name is not a signature.** `isSigned` requires stored bytes, not a
`signedName`. The pad reports nothing at all to its caller when storage fails,
so no row can come to read as signed with nothing behind it, and the suite
greps the catch block to prove it. Signatures are PNG — JPEG's blocking
artefacts around thin high-contrast strokes are the wrong compression for
somebody's name — and they are **not** `Attachment`s, so the code that deletes
a photograph can never delete a signature.

**Entitlement is judged against the day, not against now.** Contract Data 20.1
gives site access "Following Airside Induction and Permit Process completions",
and airside permits are per person, per airport, expiry-dated. A permit that
expired last month does not make September's attendance improper; one that had
already expired in September does. A permit expiring *on* the day is still
valid that day.

**Each row doubles as an action log, added 28 September 2026** on Sarel's
word watching the register live — "a record of everyone that was on site for
the day … location(s) … notes on what was done … like an action log of the
day." `location` and `notes` are asserted **not** to invalidate a signature in
either direction, alongside the fields that already did not: an activity note
filled in — or corrected — after the person has signed and gone must not
unsign them.

## `diary.test.mjs`

Guards the daily diary, split onto its own screen 1 October 2026 and rebuilt
the same day from a single free-text field into dated, categorised entries —
Sarel: "for each entry capture the category ie weather people equipment
general progress risks isues etc. For each entry i should be allowed to
capfure a time. Add save and delete and signature."

```bash
node tests/diary.test.mjs
```

**Still the same record, not a second one.** The diary is still a field of
`SiteDay` — one register per site per calendar day, the record attendance.ts
owns — so the suite asserts the screen opens or returns through
`openSiteDay`, the same store action attendance uses, rather than inventing
its own.

**One signature for the whole day, not per entry.** It attests to the log as
it stands; adding, editing or removing *any* entry clears it, asserted for
all three store actions. There is deliberately no control that deletes the
`SiteDay` itself — that would take the attendance register for the day with
it — and the suite asserts that control's absence rather than just its own
feature working.

**A category is not free text.** `DIARY_CATEGORIES` is the fixed list —
weather, people, equipment, progress, risks, issues, general — and every
entry carries its own editable time, defaulted to now and correctable
afterwards, same reasoning as capture time versus event time elsewhere in
this app.

**Old data is migrated forward, not discarded.** The v22 migration backfills
`dayStart`/`dayEnd`/`diarySignature` on a day opened before the rebuild, and
converts any old free text into one entry — category "general", since
nothing recorded which kind of thing it was — rather than silently dropping
what somebody had written.

## `evidence.test.mjs`

Guards the document and evidence collection log — TK-003 form 7, the register
behind the 180 check-points that turn on a piece of paper.

```bash
node tests/evidence.test.mjs
```

Eleven parts. The form was **missed off the first, inferred list** of what the
tablet should replace, and the reason is worth keeping in front of whoever
changes it: it looks like audit capture and it is not. It tracks ACSA's own
documents handed over on site, which is chain of custody, not observation.

**Requested is a state, and it is the useful one.** A log of what *arrived*
cannot say what is missing, and what is missing is the only question anybody
asks this between site visits. Outstanding is computed, sorted first in the
register, and printed first in the composed log — a log ordered by time buries
four unsent documents under thirty that arrived.

**Producing it contradicts the refusal.** Receiving a document clears any
standing "cannot be produced" declaration. Without that the same row reads as
both received and missing, and the register has to pick one — which is a
decision no register should be making. The stage ordering guards it a second
time, so a stale declaration can never hide a received document.

**A photograph is never an original held.** Nothing left ACSA's premises,
so it cannot be on loan however the box is ticked, and must not sit on the
return list forever. Only paper and a digital file can be handed back, and the
store un-ticks "original" when the medium cannot be one.

**The bridge.** `Response.evidencePending` means ACSA said they comply and the
proof is still to come — a debt recorded at a desk by whoever was there. If
nothing in this log names that check, nobody is chasing it and nobody will
notice until the report is being written. `pendingWithoutEntry` is the only
place the two records meet, and the screen puts the count and the check numbers
at the top.

**Custody, never compliance.** A document *bears on* check-points. There is no
path from this screen to a `Response`, a status or a finding, and the suite
greps for each.

## `adhoc.test.mjs`

Guards the record for something seen on the walk that the register does not
cover, and the one number it must never touch.

```bash
node tests/adhoc.test.mjs
```

An ad-hoc inspection item is the most valuable record in an audit and the most
dangerous one to file carelessly. Valuable because nobody asked for it: the
register is 324 check-points ACSA wrote, and the defect standing in front of an
auditor that nobody put on the list is regularly the finding worth having.
Dangerous because it looks exactly like one of the 324 unless something stops
it — and the moment "312 of 324" can become "313 of 324" by somebody recording
an observation, every completion figure this product publishes is a number
nobody can reconcile.

Eight parts, mostly about separation: the record exists and its discipline and
asset system are nullable, because an unattributed observation is a real state
and a required field would be filled with a guess; the id series is `WALK-` and
random rather than sequential, because two devices both minting WALK-03 would
merge into one record and lose an observation; it is scoped per visit and
absent-means-empty, so no persisted visit needs a migration; deleting one takes
its photographs with it; it survives a merge and the shared record; **neither
`useAuditProgress` nor `usePortfolio` may so much as mention it**, asserted on
the code because the day somebody helpfully adds walk items to the completion
figure nothing else would notice; every export sheet says which it is and the
walk sheet is never folded into the register sheet; and only the description
blocks a save.

The eighth part is the outcome control. An outcome is not a rating: the four
inspection buttons used to fill with `--bad` and `--warn`, so a Fail rendered
in the colour of an Unacceptable rating and a Not verified in the colour of a
Tolerable one. Those tokens are banned from the control, state is carried by an
icon and a word as well as a fill, and the same segment tapped twice clears the
outcome — a status set by mistake that cannot be unset turns a blank "not
captured" into an untrue Pass.

## `compliancefinding.test.mjs`

Guards the register's own half of "non-compliant becomes a finding." The walk
already had this rule (see `addAdhoc`/`updateAdhoc` in `adhoc.test.mjs`); the
324 register checks did not — marking one Non-compliant through the Checks
screen's three buttons (`setCompliance`) raised nothing unless an auditor also
ticked a specific pre-defined "issue," and that picker was removed from
`CheckDetail.tsx` months ago. Found 30 October 2026, reading a live Electrical
report: plenty of Non-compliant checks with no finding tracking them toward
closure at the next visit.

```bash
node --import ./tests/alias.mjs tests/compliancefinding.test.mjs
```

Runs the REAL store, like `sync-coverage.test.mjs` — `useStore.getState()`,
not a source-text stand-in for it. The first version of this file was
regex-on-source only, like `adhoc.test.mjs`; independent review 30 October
2026 found a real duplicate-raise bug none of its static checks could have
caught, because none of them called `setCompliance` and looked at what
findings actually came out. The guard was scoped by `originVisit === visit`,
but a finding's whole point is to persist across visits until closed — a
check still broken at the next visit gets re-tapped Non-compliant, the old
guard never saw the still-open finding from before, and minted a second. The
same bug independently broke `FindingDetail.tsx`'s "link to a check" flow,
which attaches `checkId` to an orphan finding raised on an EARLIER visit then
calls `setCompliance` — the visit-scoped guard missed the just-linked finding
and raised a duplicate on the check the reviewer had just finished linking it
to. The fix scopes the guard by `checkId` + `entity` + "not already Closed"
instead, and this suite pins both scenarios live: a non-compliance
re-confirmed across two different visits raises only once, and the
link-to-a-check flow raises nothing extra — plus that a CLOSED prior finding
correctly does NOT block a fresh one (a regression after a real fix is a new
non-compliance), and that nothing withdraws a raised finding when the verdict
later changes away from NC: unlike the old issue picker's own
`removeFindingsForIssue`, this mechanism owns no `issueIndex` that uniquely
marks "its" finding, so a desk reviewer's own finding against the same check
would look identical, and leaving a stale finding for a person to close is
the safer of the two wrong answers.

## `raisefinding.test.mjs`

Guards the second entry point for raising a finding — Sarel: "there might be
findings that we pick up which is not relating to a specific audit check...
make sure there's an easy way to capture findings, to link it to a discipline
and or asset type and or a question or a check." The Findings screen
(`src/app/(app)/findings/page.tsx`) reviews and rates findings that already
exist; until `RaiseFindingSheet.tsx`, nothing on it let an auditor raise one,
so a non-compliance with no check behind it had nowhere to go but the walk
screen's own promote-an-observation flow.

```bash
node tests/raisefinding.test.mjs
```

Source-read, like `adhoc.test.mjs`'s own coverage of `AddItemSheet.tsx` — a
UI call's shape is exactly as checkable from the call site as from running
it, and this repo's own suites already draw that line. Five parts: the data
model already supports a checkless finding (`Finding.checkId: string | null`,
pre-existing) with discipline and asset system required on every finding
regardless; the sheet exists, is built on this app's own `Sheet` primitive
rather than a hand-rolled modal, and is actually reachable from the Findings
screen; discipline is required to save and asset system and check-point are
both genuinely optional — "and or asset type and or a question or a check";
the check-point search is the *same* fuzzy match the ⌘K jump-to-check palette
(`AppShell.tsx`) runs, not a second one that can drift from it; and the
`addFinding` call this sheet makes defaults every field `AddItemSheet.tsx`'s
own `raiseFinding` call does — `severity`, `likelihood`, `rootCause`,
`actionStatus: "Open"`, `ratingConfirmed: false`, `adHoc: true` and the rest —
identically, field for field, so the two capture paths cannot drift into two
different shapes of finding. `checkId` is the one field that differs: a
literal `null` in `AddItemSheet.tsx` (that flow can never have one) against
this sheet's own picked-or-null variable.

**What actually proves a checkless finding reaches the next visit's
Follow-up screen is run, not read** — see `carryforward.test.mjs`'s seventh
part, which calls `outstandingFor()` and `fromCarried()` directly.

## `review.test.mjs`

Guards the one rule Visual review exists to protect: a review comment is a
conversation *about* the evidence and is never merged into
`Response.observation` (the auditor's record of what they found) or
`Finding.description` (what reaches ACSA and the SACAA). An engineer who thinks
their aside might be quoted in an audit report writes a different, more careful,
less useful comment — and a report that quietly absorbed one would be
misattributing a finding.

```bash
node tests/review.test.mjs
```

Six parts: the screen writes neither observations nor findings; feedback belongs
to one entity and visit; author and side are recorded on every note; resolving a
comment keeps it and is reversible; the screen is genuinely reviewable
(discipline first, evidence only, lightbox, transcripts, revoked object URLs);
and ACSA can reach it despite being read-only everywhere else.

## `tablet.test.mjs`

Guards that the tablet is treated as the device, not a narrow desktop. Three
things were wrong at once and all three cost capture rather than looks: a mouse
design's 26px targets tapped with a gloved thumb; the check screen going
two-pane only at 1280px, so an iPad in landscape (1180px) stacked and put the
whole reference column above the controls; and field mode — the walkabout
screen — never showing the researched walkabout options at all.

```bash
node tests/tablet.test.mjs
```

Five parts: a `pointer: coarse` floor a mouse never sees; capture never below
the fold; field mode doing the walkabout it exists for, including the library's
own "wants a photograph" flag; fewer scrolls; and the two scope bugs this pass
turned up. A sixth, added later: Sarel, on a real phone screenshot of "Add an
inspection item" — "doesnt look like you made any changes tonight on the
inspections page for mobile." The earlier field-capture mobile pass had
touched CheckDetail.tsx, the "Checks" tab (`/capture`) — not "Inspection"
(`/field`), a different screen the bottom nav's own label names. Closes the
same attribution-line clutter on `/field`'s own per-check sheet and
AddItemSheet's explanatory paragraph, and un-compacts AddItemSheet's Photo/
Voice note buttons so they read as labelled and prominent, same as
RaiseFindingSheet's own.

## `refresh.test.mjs`

Guards the "Refresh" menu item Sarel asked for — the second version of this
feature. The first was a swipe-down gesture, built and then deliberately
backed out: "maybe to be safe add a refresh button instead of adding the
scroll down to refresh." A custom touch gesture on a screen that already
scrolls for 168,000 pixels, two days before a live audit, was worth being
cautious about; a menu button that calls the same action is not. The
browser's own pull-to-refresh stays off on purpose either way
(`overscroll-behavior-y: contain`, guarded separately by tablet.test.mjs's
own "pull-to-refresh cannot reload the app mid-walkabout") — a reload
mid-walkabout throws away where the auditor was and what was half-typed.

```bash
node tests/refresh.test.mjs
```

A source-read, same as tablet.test.mjs — this is a menu item inside a
masthead dropdown, not a flow worth standing up a browser for. Checks that
no touch-gesture component was left behind to sit beside the button; that
Refresh is a plain one-tap MoreItem; that it calls the exact same
`shared.syncNow()` the Shared record sheet's own "Sync now" button already
uses (SharedPanel.tsx) rather than a second copy of what a sync does; that
it is hidden entirely where there is nothing to refresh (no shared record
configured for this deployment at all); and that it is ALSO hidden on a
locked device, the same gate SharedPanel's own button already uses —
`syncNow()` has no passphrase to sync with there, and without this gate the
button would sit in the menu and silently do nothing when tapped.

A SECOND, DIFFERENT "REFRESH" lives in the same file now — Sarel, after not
seeing a shipped change on his phone: "add a refresh button to the ap so
that i can click to refresh it to make sure i get the latest version of the
app and pages." The item above pulls the latest DATA; this one pulls the
latest CODE, by forcing `registration.update()` rather than waiting for the
browser's own once-a-day check. Checks that "Refresh app" is its own menu
item, not folded into the data one; that it calls `getRegistration()` and
`update()` rather than just reloading and hoping; that it always ends in a
`location.reload()`, found update or not, since a device that checked and
found nothing current is still the honest answer to "refresh it"; and that
it carries no shared-record gate of its own — the app itself needs no team
record configured to be worth updating.

## `checkscreen.test.mjs`

Guards the shape of the check screen through three redesigns. First it was cut
down to a brief, then — Sarel having used the brief — merged into one tabbed
panel with the compliance buttons in a pinned bar. Build prompt 3 ("the check,
one screen", 21 Nov 2026) removed the tab strip outright: Interview, Evidence
and Walk are flat rows, always visible; ACSA requirement, ACSA wording, Flag
for review, "How to ask" and the carried-forward prior finding are Sheets, one
tap away rather than a tab switch; Save is gone too (build prompt 2), replaced
by one "Next check" action in the same pinned bottom bar.

```bash
node tests/checkscreen.test.mjs
```

Two kinds of assertion, and the second matters more. First, that the shape is
the one build prompt 3 asked for: the question and the three channel rows on
screen by default, no `role="tablist"` left anywhere; only the check's own
identity pinned, not the rows below it; the full evidence line never cut off
(a tap away in the Evidence Sheet, even though the row itself previews it
truncated); the site's stricter threshold inside the standard rather than
beside it; the compliance buttons in the pinned bar with Next check, at 44px,
in exactly one place in the file; the answer box, voice note and camera pinned
with them; Interview/Evidence/Walk each gating on their own Setup channel;
Issues showing even at zero; the new per-check Internal note sitting beside,
not replacing, the older per-asset-system one; and ACSA wording/Flag for
review/the prior finding all still reachable from the "More" Sheet. Second,
THAT NOTHING WAS DROPPED — every field the register carries for a check is
still rendered somewhere, because a redesign that quietly loses the external
basis is not a tidier screen, it is a smaller audit.

It also pins the layout bugs the earlier redesigns turned up: the header
compaction being driven by the scroll container rather than by a breakpoint;
and the long-title clamp-and-expand control staying reachable.

## `figures.test.mjs`

Does the prose still match the register? It did not.

Rev A2 shrank the check-list from 374 rows to 324 and the app followed it —
every count on screen is derived. The *words* did not. README, these notes and a
dozen source-file headers went on quoting a register of 374, a library of
11,179, a desk-and-field split of 365 and 314, an overlap of 305 and 89 carrying
a question to ask. Not one was true, and every one was written to be helpful.

```bash
node --import ./tests/alias.mjs tests/figures.test.mjs
```

A stale number in a comment is not a typo. This repo's comments are how the next
person learns why a thing is the way it is, and a header opening with a figure
15% wrong quietly devalues everything after it — worse here, because a reader
has no way to tell a stale figure from a deliberate one, and these particular
figures are the shape of the engagement.

So the suite derives them: it reads `checks.json`, the Answer Library and the
site table, works out what is true, then reads every markdown file and source
comment for a number written next to "check-points", "checks" or "options".
Anything that does not match is a failure naming the file and the line. Years
are excluded ("Sep 2026 checks" is a visit) and this file is exempt, because it
quotes the superseded figures to explain them.

## `home.test.mjs`

Guards the landing screen at `/home`. The app used to open in the capture
workspace — a discipline rail, a chip grid and 315 rows of work, before anything
had said which audit you were in or what was waiting.

```bash
node tests/home.test.mjs
```

Five parts, and each one guards a failure that a screenshot cannot show.

**It lands.** `/` redirects to `/home`, the brand mark returns to it, the screen
names itself in the shell's one `h1`, and it is precached so a bookmark opens it
with no signal. The manifest still starts at `/capture`, asserted here as well
as in `offline.js`: `start_url` must be a real screen, because a launch that
begins with a redirect begins with a network request.

**Every number is derived.** No literal 324, 319, 200, 315, 299, 290 or 3,086 in
what the screen renders — comments are stripped first, because the prose in this
repo explains where a figure comes from and quotes it while doing so. The
checklist comes from `checksAt`, the two halves from `needsDesk` / `needsField`,
"started" from captured work rather than a flag, and anything across audits from
`useAuditProgress` rather than a reach into `byVisit`.

**It is not a second dashboard.** The compliance breakdown, the B170 001M heat
map, movement against 2025 and the portfolio table are `/dashboard`'s, and the
suite asserts both that this screen does not repeat them and that the dashboard
still has them — otherwise it would go on passing against a screen that had
moved.

**Its map matches the system.** The flow strip's seven `href`s are real route
directories and its labels are the navigation's own labels, in the order an
audit uses them. A landing page confidently pointing at a 404 is worse than no
map.

**It renders honestly.** The clock is read through `useSyncExternalStore` with 0
as its server snapshot, so nothing the clock touches differs between the
server's HTML and the first client render; every status dot says what its colour
means; and the calendar strip's scroller is positioned. That last one is not
cosmetic — unpositioned, its ten cards counted toward the *document's* scroll
area and the whole shell panned 1,244px sideways on a phone while looking
perfectly correct. `e2e.js` asserts the viewport itself does not move.

## `merge.test.mjs`

Two auditors, one audit. Squawk keeps the audit in one device's IndexedDB, which
is right for an apron with no signal and wrong for a team — and a team is what
does an ACSA audit. Until the shared record exists, a day's work comes back
together by each auditor sharing a bundle and one device merging the rest.

```bash
node --import ./tests/alias.mjs tests/merge.test.mjs
```

**The one suite that runs the real module rather than reading it**, because
`src/lib/merge.ts` is pure: state in, state out. Every assertion is the actual
function deciding. The ones that matter are not about what merges but about what
must never be lost:

- **Evidence is unioned, not overwritten.** A photograph on the losing side of a
  last-write-wins is still a photograph of a defect at a national key point.
  Dropping it would be destroying evidence to settle a clash of timestamps.
- **An append-only log stays append-only**, and a note both devices already held
  is not doubled.
- **Merging the same file twice changes nothing**, because an auditor will do
  that.
- **A bundle from the wrong audit is refused, not warned about.** Cape Town's
  captures inside King Shaka's visit is a mistake nobody catches until the
  report is with ACSA.
- **One defect raised by two auditors is reported, never folded together.** Both
  tap the same issue button on the same check; each device mints its own random
  id; the merge keys on id and keeps both, so the audit counts one defect twice
  — rated twice, and twice in what reaches ACSA. Combining them would be worse
  than the duplicate: "no single line diagram displayed" is one finding *per
  switch room*, and the asset tags are how they are told apart. Folding those
  together destroys a real finding at a national key point. So the rule is only
  ever used to **ask** — and only about pairs the merge just brought together,
  because a duplicate somebody has already looked at and kept must not be raised
  again on every sync. A system that repeats a settled question gets muted.

Its last section reads the store and `src/lib/shared.ts` instead, for the claims
that are about wiring rather than logic — including that **a refused merge does
not advance the pull cursor**. The shared record pulls rows, merges them, and
stores the cursor the server sent back; if the merge is refused because the
bundle names an audit the device is no longer in (somebody switched airport
mid-sync), nothing is applied, and moving the cursor anyway means those rows are
never pulled again. Another auditor's afternoon would never appear on that
device, with nothing said. The push watermark two lines below already had the
rule and said it in words — *a failed sync must re-send, not skip* — and the
pull cursor did not. Also: that every mutation stamps `updatedAt`, that `importBundle`
refuses before it writes, that a merge of one airport cannot reach another's
records, and that the version 13 migration back-fills rather than defaulting a
half-captured tablet to zero — 0 loses to everything, so it would have lost to
an emptier copy.

## `portals.test.mjs`

Guards that a check appears where it can actually be answered. The register
declares per row how each check-point is verified — Evidence, Question, Site
Physical Verification — and nothing read it: Capture listed all 324 including
the nine an auditor at a desk cannot answer, and Field routed on whether
someone had written walkabout text.

```bash
node tests/portals.test.mjs
```

Part 1 parses `checks.json` **independently** of `src/lib/verification.ts`, the
way the matrix test bands the matrix against its own table — so the counts are
checked against the data rather than against the module agreeing with itself.
It caught a real arithmetic error on the first run: the overlap came out two
short of what the distribution tempts you into, because the
`Site Physical Verification + Question` rows are desk work as well and it is
easy to count them once.

The routing it asserts: **desk 315 · field 290 · overlap 281 · desk-only 34 ·
field-only 9 · orphaned 0.** Field fell from 299 on 2026-09-11, when the walk
list moved off `vtype` onto the register review's `inspect` and nine checks
with nothing whatever to look at came off the tablet. Both failure modes are guarded and they pull in
opposite directions — blanket duplication makes each list meaningless, and an
orphaned check is worse because nothing on screen would ever say so.

## `reset.test.mjs`

Guards the Start again control used during a dry run. Everything a reset does
is unrecoverable — no server copy, no undo, and the tablet's IndexedDB is the
only place a half-captured audit exists — so it must be reachable, hard to hit
by accident, and it must clear the media as well as the records.

```bash
node tests/reset.test.mjs
```

Five parts: reachable in the shell and closed to ACSA; two separate scopes;
media actually deleted (a visit reset sweeps its own blobs, a full reset sweeps
the whole `squawk-media/` prefix so orphans go too); arm-then-confirm with a
count of what is about to be lost and disarm-on-scope-change; and reference
data — the 324 checks, the Answer Library, the 23 seeded findings — never
touched.

## `completion.test.mjs`

Guards that a check is complete only when every mode it declares has been
answered. There was one `captured` flag set by whichever screen saved first, so
for checks needing both a document review and the asset seen — all 324 of
them, since Capture and Field both list the full register — ticking it
at a desk marked it done — the dashboard counted it, the export said
"Captured: Yes", and nobody had walked out to look at the pump.

```bash
node tests/completion.test.mjs
```

Six parts: both halves recorded with who and when; `captured` derived rather
than asserted; each screen counting its own half (a field card must not grey out
because someone read a file at a desk); the auditor told plainly what is still
outstanding; the export reporting Desk done / Site seen / Complete as three
columns; and the v6 migration carrying a dual-mode check to the desk half
**only** — claiming the field half would assert a site visit that may never have
happened.

## `audits.test.mjs`

Guards that any audit can be reached and new ones created. `programme.json`
seeds six visits and all six are at King Shaka — the other nine entities had
none, so the entity picker could reach O.R. Tambo with nowhere to put anything
captured there.

```bash
node tests/audits.test.mjs
```

Five parts: the file still covers one entity (asserted, so the gap stays
visible); created audits persist and merge into one ordering with the seeds; a
visit id is validated as `YYYY-MM` on the way in, because carry-forward decides
what came before by sorting it; deletion cannot lose work — seeded audits are
never removable and one holding responses *or findings* is refused; and the way
in is visible, since the strip was already clickable and nobody clicked it.

A SIXTH PART, added after Sarel — on mobile, trying to switch to the East
London audit — reported "i cant change the audit to the East London audit,
clicking on it doesnt do anything." The row read as a tappable card but only
the small "Open" button inside it actually had an onClick; a thumb landing
anywhere else on the row, which is most of it, got nothing back. Checks that
an unopened row's own click (and its keyboard equivalent — role, tabIndex,
Enter/Space) calls the same `openAudit` the Open button does; that an
already-open row carries no click handler of its own, so there is nothing
for a stray tap to quietly repeat; and that Open/Edit/Remove each stop their
own click from also reaching the row, so correcting a date or removing an
empty audit never also switches into it.

## The browser suites

`playwright` is not a dependency of this project — install it locally when you
want to run these:

```bash
npm i -D playwright && npx playwright install chromium
```


```bash
npm run build && npm start &
npx playwright install chromium        # first time only
BASE=http://localhost:3000 node tests/e2e.js
BASE=http://localhost:3000 node tests/robustness.js
BASE=http://localhost:3000 node tests/exports.js
```

- **`e2e.js`** — the walk through the product: raising a finding from an issue
  chip, rating it on the matrix, verifying a 2025 finding, the coverage guard,
  IndexedDB persistence across a reload, the command palette, dark mode, and
  horizontal overflow at 390px.
- **`robustness.js`** — the unhappy paths: empty states, division by zero,
  duplicate findings, a 2,000-character observation and a 400-character unbroken
  token, the ACSA read-only role, keyboard-only navigation, an unknown check id,
  an unknown route.
- **`exports.js`** — captures a check, agrees a rating, raises a hazard,
  downloads the workbook and the CSVs, and reads them back: the filename carries
  entity, visit and date; the photograph index matches the files in the zip; the
  Hazards sheet carries both rating instruments in their own columns and the
  empty ERM ones say they are unsupplied rather than reading blank; the Findings
  sheet names the hazard each finding ended up in; and the ACSA role has no
  export control.

Screenshots land in `shots/`.

## `voice.test.mjs`

Guards the seams around a voice note, which are three separate decisions that
must not collapse into one another: the recording (always, locally, no key), the
browser's live dictation (off until switched on, because it streams audio to the
browser vendor's speech service), server-side transcription (per note, on a tap),
and the model's write-up (a suggestion, never the record).

The invariant worth stating on its own: **a rewrite never overwrites the
verbatim transcript.** A tidy sentence that dropped an item or changed a number
is only catchable if the original is still sitting next to the audio.

```bash
node tests/voice.test.mjs
```

**Run it after any edit to `src/lib/media.ts`, `src/components/Capture.tsx`,
`src/app/api/transcribe/route.ts`, or the AI assistance section of
`AppShell.tsx`.**

## `sites.test.mjs`

Rev A2 covers 3,086 check-points across ten sites, and the tempting reading is
that it is ten registers. It is not: every site uses the same 324-item register
and the same check-point numbers, and where one does not apply its number is
simply not used there. Squawk therefore holds the register **once** and derives
each site's ids and applicable set.

Part 1 defends that shortcut the way `risk-matrix.test.mjs` defends the matrix —
it recomputes every site's count from the register and the applicability rules
and compares against the counts Rev A2 publishes: 324 at the three international
airports, 319 at the six regionals, 200 at Corporate Office, **3,086 in total**.
If those ever disagree, the shortcut is no longer equivalent to the all-sites
file and the register has to be stored per site after all.

Part 3 guards the quieter half: almost nothing about the register is the same at
all ten sites — not the count, not the disciplines, not the asset systems, not
the prior findings, not the ids — and all of it used to be module-level
constants computed from the whole register.

```bash
node tests/sites.test.mjs
```

**Run it after any edit to `src/lib/sites.ts`, `src/lib/register.ts`,
`src/data/checks.json`, `priorFindings.json`, `priorRatings.json` or
`programme.json`.**

## `persite.js`

The browser half of the above. Drives four sites of three different classes —
King Shaka (324, 15 open 2025 findings), O.R. Tambo (324, 33), Bram Fischer
(319, none) and Corporate Office (200, none, and no Civil work at all) — and
reads the counts, the check-point ids and the carried findings **off the
rendered page**, because the failure it guards against is a screen showing the
whole register's numbers while claiming to be at a site.

```bash
npm start -p 3000 &
BASE=http://localhost:3000 node tests/persite.js
```

## `photos.test.mjs`

Three things about a photograph that must stay separate: how it is **stored** (a
phone photo is 4-12 MB as taken, so every image is re-encoded to 1600px / q0.82
first, with the EXIF capture date read off the original before the canvas
destroys it), whether it is **captioned** (uncaptioned is shown as incomplete and
exported as NO CAPTION, because a blank cell reads as "nothing to say"), and
whether it is **sent** (`ASSIST_VISION`, enforced in the route).

```bash
node tests/photos.test.mjs
```

It also covers a fourth thing, which is what happens when a capture **cannot**
be stored. Both write paths were `await putBlob(...)` followed straight by
`onCaptured(...)`, with no catch: on a full tablet the promise rejected, the
attachment was never added, and the auditor — who had just pressed the shutter
on a defect at a national key point — saw nothing at all. No error, no
photograph, no reason to think anything had gone wrong. They walk on. Selecting
eight photographs and having the second fail took the other six with it.

A quota is the case that will actually happen: this is a phone, on a long day,
holding an audit and a few hundred photographs. So it is named as itself and
given a way out, the guard sits **inside** the loop so one bad file cannot drop
the rest, the count of what was lost is said in words an auditor can act on, and
the voice path releases its button in a `finally` so a throw cannot strand it
mid-record. Nine assertions, all of which fail against the code as it was.

**Run it after any edit to `src/lib/media.ts`, `src/components/Capture.tsx`,
`RootCauseAdvice.tsx` or `src/app/api/assist/route.ts`.**

## `hazards.test.mjs`

The register that answers *what could happen?*, as opposed to the one that
answers *what did we see?*. Rating findings instead of hazards produces a risk
profile made of paperwork — no gaseous suppression in a substation, a
fire-detection gap in the same room and an unsigned maintenance record for the
panel in it score as three medium paperwork risks where there is one red
physical one — and it reads perfectly plausible.

Parts 1–4 **run the real parsers and context builders** out of
`src/lib/assist.ts` rather than reading them, because the rules that matter
there are arithmetic no regex would catch: a finding claimed by two groups stays
in the first one only, a group naming a finding nobody sent is refused rather
than created empty, and an unrecognised confidence degrades to `low` instead of
`high`. A finding in two hazards is double-counted in every total downstream.

The rest is source-reading, in the pattern of `risk-matrix.test.mjs`: nothing
the assistant returns is applied without a tap; the rating block is written once
and rendered from both screens; and the re-read prompt still carries the sentence
that stops a model raising a likelihood off a rusty panel — likelihood on this
scale is occurrence history, and a photograph cannot show that.

```bash
node tests/hazards.test.mjs
```

**Run it after any edit to the hazard register, `RecordActions.tsx`, the assist
parsers or the `hazard` / `consolidate` / `reassess` prompts.**

## `erm-matrix.test.mjs`

ACSA's **second** rating instrument: J050 001FW *Combined Assurance Framework*
cl. 9.2.2. Business risk, priorities I / II / III, and clause 9.1.2 decides
what enters the Combined Assurance Coverage Plan.

The grid is transcribed independently from the framework and checked cell by
cell, the way `risk-matrix.test.mjs` is written against B170 001M — 25 cells,
the 10 / 9 / 6 split, the percentage bands, the priority meanings.

It exists for the reason the B170 suite does **and one more**: the two matrices
look similar enough to be confused and their consequence axes run in *opposite*
directions. B170 severity goes A (Catastrophic) → E (Negligible); ERM
consequence goes 5 (Catastrophic) → 1 (Minor). Anyone tidying them into one
shape inverts this one silently, and the priorities stay plausible while being
exactly wrong.

Later parts compute the **five cells where the instruments disagree** — 1B, 2A,
3B, 4C, 5D — from both grids rather than asserting a remembered list, and check
that ERM is the harsher of the two in every one. Those five are why the Rev A2
register looked like it had a transcription error: it carries this matrix, not
B170 001M. They also assert the separation holds in the code, not only in the
comments: nothing derives one rating from the other, a likelihood carried across
is marked as an assumption, and an unagreed ERM rating reaches no export column.

**Run it after any edit to `src/lib/erm.ts` or `src/lib/risk.ts`.**

```bash
node tests/erm-matrix.test.mjs
```

**Run it after any edit to `src/lib/erm.ts` or `src/lib/risk.ts`.**

## `flow.js`

**Does the number move, and does it move only when it should?**

Every screen derives its figures from one store, and the invariant the whole
application is built on is that a rating the group has not agreed reaches no
KPI, no dashboard and no export. That rule is easy to state and easy to leak.
It leaked: `currentRating()` — which decides whether an asset system reads
Unacceptable, Tolerable or Acceptable this visit — was written twice, on the
dashboard and on closure, and **neither copy checked `ratingConfirmed`**. A
finding raised by tapping an issue button arrives carrying that button's
*suggested* severity, so it banded immediately, and one tap could move the
Improved / Unchanged / Worsened counts against March 2025 — the headline
comparison in the out-brief.

Reading the code did not catch that. It survived because the rule *is* applied
correctly in `exports.ts`, in `carryforward.ts` and in the dashboard's own
`rated` list, each within a few lines of a comment saying so; these two
functions were somewhere else.

So this suite drives a real browser through the auditor's actual path — capture
a check, raise a finding, agree a rating, consolidate a hazard, open closure —
and asserts **what changed and what did not** at each step. Two assertions carry
the weight, and they are deliberately a pair: the movement counts must not move
on a suggestion, and they must move once a person taps the cell. A guard that
never lets anything through is not a guard.

It watches all three movement counts rather than one. Watching only *Worsened*
let the defect through the first time this suite was written: the issue button
on that asset system seeds an **Amber** suggestion and the system was Tolerable
in 2025, so the ungated code scored it *Unchanged* and an assertion aimed at
Worsened saw nothing.

```bash
BASE=http://localhost:3000 node tests/flow.js
```

It also compares two cells in the **same band** — 5A, just agreed, against 5B,
which is Red too and was not — and asserts they do not paint the same. The
report fills an agreed cell solid with white text; a suggestion keeps the soft
tint. If those ever converge, the distinction has quietly stopped existing and
nothing else in the suite would notice.

**Run it after any change to how a figure is derived** — the store's selectors,
the dashboard, closure, or anything that reads `ratingConfirmed`.

## `offline.js`

The suite that answers the question the rest of the repo assumed: **does the app
open with no signal?** Everything else about not losing captured work — the
IndexedDB store, photographs surviving a reload, the sync queue waiting for
signal — took for granted that the app had already loaded. It had not earned
that. Before the service worker, an auditor airside who closed the tab, or whose
phone dropped the page from memory (iOS does this aggressively), got a browser
error page and could not reach a single thing they had captured.

```bash
BASE=http://localhost:3000 node tests/offline.js
```

So it loads the app, **cuts the network with `context.setOffline(true)`**, and
drives it. Reading the source would prove a service-worker file exists, which is
a different claim. It checks the cold start, a second screen from its own URL,
the bare address (a redirect, and therefore the one most likely to break), that
work captured before the signal went is still on screen, and that both lazy
payloads — the Answer Library and the asset register — are reachable with no
signal.

**The day after a deploy is its own scenario**, and it found a real one. The
navigation strategy is cache-first-then-revalidate, so a deploy lands, the
auditor opens the app with signal and is served the cached shell instantly while
the new html is written behind them, they walk out and lose signal, iOS drops
the tab — and they reopen to a shell asking for chunk filenames nobody ever
fetched. Content-hashed assets cannot go *stale*, but they can be **absent**,
and absent offline is a blank page airside with the whole audit sitting
unreachable in IndexedDB: the exact failure the worker exists to prevent,
arriving by a different door. The suite drives it — the navigation is answered
with html naming a build the device cannot fetch, then the network is cut — and
requires the app to still open. A shell one build **ahead** of its own chunks is
worse than one behind, which merely works.

It also asserts the things that must **not** be cached, each of which would be a
defect rather than a missing optimisation: no `/api` response (a cached
availability probe would tell an auditor a model is configured on a deployment
where it is not), not the OAuth redirect (it carries a code and a state in its
URL), nothing cross-origin (the photographs are not copied into a second store
as a side effect of a routing rule), and not the redirecting root (handing a
redirected response to a navigation is a hard error in every browser).

## `team.js`

The same hand-over, driven for real. `merge.test.mjs` proves the rules; this
proves the whole route, because the rules being right is no use if the file
never leaves the first device or never arrives at the second.

```bash
BASE=http://localhost:3000 node tests/team.js
```

Two browser contexts as two tablets. The first captures a check, raises a
finding and shares its captures; the file is read and checked — it names its
audit and who shared it, every record says when it was written, and **no image
bytes travel in it**. The second context starts empty, merges the file, and the
other auditor's work is then in its audit and on its findings screen. Then it
merges the same file again, because an auditor will.

## `preflight.js`

`/preflight` is the screen that answers "will this device work" before somebody
is standing on an apron finding out that it does not. Squawk asks a lot of a
phone — audio, photographs, an audit in IndexedDB, a cached copy of itself, a
queue pushing evidence to the record store — and any of it can be off, refused
or full on one particular device.

```bash
BASE=http://localhost:3000 node tests/preflight.js
```

Two things make the screen worth having and both are asserted: it reports what
is **true** about the device it is running on — the worker really registered,
the database really wrote and read back, the space is in bytes rather than
adjectives — and **it never asks for a permission nobody pressed a button for**.
The microphone and camera stay untested until someone taps, because a permission
granted to get rid of a dialog is not a test that the microphone works.

The microphone is then tested properly in a second browser launched with
Chromium's fake capture device, the same way `ai.js` records a real voice note:
a headless browser has no audio hardware, so pressing the button in the first
context would be testing the sandbox rather than the app.

**The clock row is the one worth understanding.** Two auditors who answer the
same check settle it on whichever device says it answered LAST — every
contested record, over the wire and in the file merge alike, resolves on the
`updatedAt` stamped by the device that made the edit. That is the right rule
with right clocks and a silent thief with a wrong one: a tablet running ten
minutes fast wins every clash it is part of, including against a better answer
somebody gave afterwards, and nothing about it is visible to anyone. The suite
drives a context whose `Date.now()` is an hour fast (overridden before any of
the app's script runs, so the page genuinely believes it) and requires the
screen to say so **in minutes rather than milliseconds** and to say what it
costs. It also requires a device with a good clock not to cry wolf.

## `shared.js`

Several auditors, one audit, over the wire. `merge.test.mjs` proves the rules
and `team.js` proves the file route; this proves the shared record — two browser
contexts as two tablets, a real Next server holding the secret key, and **a
Supabase this suite can turn off on purpose** (`tests/fake-supabase.mjs`, which
implements the two endpoints the route calls with the same conditional-upsert
and commit-time semantics as the SQL migration).

```bash
node tests/shared.js        # starts everything it needs
```

Sarel asked for it "in all scenarios with multiple auditors offline and online
as expected and also test some edge cases and do negative testing", and **the
negative half is the half that matters**. A sync that works when everything is
fine is table stakes. What decides whether a team trusts it:

- an **unconfigured deployment says so and refuses to sync** — it never falls
  open, and it **names which of the three variables are empty**, by name only:
  a half-configured deployment names exactly the two that are missing, a working
  one names none, and nothing it reports carries a value, a length or a prefix
  of one;
- **a device that has not joined is told so on arrival**, unprompted, by a
  banner in the flow of the page rather than a panel over the sticky compliance
  bar; joining from the banner puts the device in the audit and keeps the
  passphrase it accepted; "Not now" stays dismissed across a reload without
  quietly letting the device in; and a device already in the audit never sees
  it;
- a wrong passphrase is refused, tells you nothing about the real one, and is
  never kept on the device;
- guessing is slowed to a crawl, and one client being throttled does not lock
  out another;
- **a row cannot name an audit the request did not authenticate for** — the
  server re-scopes every row to the audit it authenticated;
- **a device out of a basement cannot push its stale copy over newer work**;
- an oversized body is refused rather than stored;
- offline, the app says so, says nothing is lost, and goes on capturing;
- work captured with no signal goes up **by itself** when signal returns;
- when the record is down the app says so plainly, keeps capturing, and
  recovers on its own;
- **two auditors who answered the same check in a basement converge** on the
  later answer when they come up, rather than on whoever synced first;
- a device whose passphrase has stopped working is told, and the passphrase that
  stopped working is dropped rather than retried forever;
- **a check captured on one tablet is never invisible to the rest of the team**,
  even when one auditor's push is still committing while another is handed a
  cursor past it;
- **one defect raised by two auditors is flagged rather than counted twice**,
  and both findings survive — the app asks, it never decides;
- and syncing over and over neither grows the record nor duplicates a finding.

The commit-time one is worth reading in full. Postgres reads `now()` at a
transaction's START and makes its rows visible at its COMMIT, so a slow push
lands carrying a timestamp from before it began — older than a cursor another
device may already hold. That device excludes those rows from every pull it ever
makes again, and the slow device will not re-send them, because its own push
watermark has moved on. Nothing reports a problem; the workbook is just short.
It takes one push overlapping another, so it appears at three auditors rather
than two, and the fix is to hold the cursor a minute behind the newest row.

**The suite could not have caught it as first written.** `fake-supabase.mjs`
stamped each row at write time, in order — *better behaved than Postgres*, and
so it proved something that was not true. It now stamps once per transaction and
takes a `__lag` control that holds a push open before it commits, which is the
only way the race can be expressed at all.

It found two real defects on its first run. An offline device said *"no shared
record on this deployment"* — because the probe that asks cannot get an answer
with no network, which is the worst possible wrong answer: it tells an auditor
in a basement their team is not sharing an audit at all. And a save waited up to
thirty seconds for the next tick, which is now a debounced sync a couple of
seconds after the last save.

## `vision.js`

The one suite that does not read the source. It stands a stub endpoint in front
of the assist route, sends photographs through `/api/assist`, and inspects **the
bytes the route forwarded** — because a client that is told not to send images
and a server that refuses to forward them look identical from outside until you
look. With `ASSIST_VISION` unset it asserts no image block *and* no image byte
reached the network; with it on, that all three arrived in the documented shape,
and that over-cap requests are refused rather than truncated.

The same stub also answers what the route ASKED for, which is where the model
choice is checked: that the request names the configured model, that a wording
task and a judgement task are sent at different effort levels, and that the
token budget leaves room for a thinking model to think before it answers — a
budget sized for a non-thinking model truncates a JSON answer mid-object and
returns nothing, which reads on screen as "the model is broken". And because a
decline arrives as an HTTP 200 with no text, the stub can be told to send one,
so the route's handling of it is exercised rather than assumed.

It starts and stops its own servers — nothing needs to be running first — using
`ASSIST_ENDPOINT` to point the route at the stub.

```bash
node tests/vision.js
```

## `record.js`

Sarel's requirement in one sentence: photographs must go to cloud storage for
the record, **and** they must remain on the capturing device. Those pull against
each other in the obvious implementation — upload, then free the space — and the
failure would be invisible until an auditor tried to look at their own
photograph on an apron with no signal.

So this drives a real browser against the real route with a stub blob store
standing in for Vercel, and checks both halves: the image left, and the image is
still here. It also checks the queue drains without anyone pressing anything,
that the object lands under the path the workbook refers to, and that a reload
does not re-upload what is already stored.

```bash
node tests/record.js
```

## `ai.js`

Needs the app running twice: once with no keys, once fully configured — the only
suite here that wants two deployments at the same time, because what it is
really testing is whether the app is honest about which one it is talking to. It
asserts that the offline composer works without a model, that the AI controls
are hidden without one and shown with one, that a model failure is reported
honestly and leaves the record untouched, that a draft is never written to the
record until it is accepted, and that the help panel names every path by which
data can leave the device.

Its third block records a real voice note against Chromium's fake capture
device, which is the only way to see the controls that hang off a note that
exists — and confirms that live text does not run when nobody switched it on.

```bash
npm start -p 3000 &                              # no keys
ANTHROPIC_API_KEY=<anything> ELEVENLABS_API_KEY=<anything> npm start -p 3001 &
BASE_NO_KEY=http://localhost:3000 BASE_WITH_KEY=http://localhost:3001 node tests/ai.js
```

Neither key has to be valid — invalid ones exercise the failure paths, which are
the branches worth testing. The transcription *success* path cannot be tested
without a real key and is the one thing here that has never run.

**Both keys, on the keyed server.** `ELEVENLABS_API_KEY` is not optional on the
second deployment even though most of this suite is about the model: Transcribe
is offered only when `/api/transcribe` reports itself available, so a server
started with `ANTHROPIC_API_KEY` alone hides the button and *"Transcribe is
offered on the note"* fails. That failure is the suite being right about a
deployment that really is missing a key — it is not the suite being stale, and
it was misread as staleness for a day. `tests/run-all.sh` sets both, which is
the reason to run it from there rather than by hand.

## `a11y.js`

Can this be used by somebody who cannot see it — or, far more often here, cannot
see it *well*? Squawk is read on a tablet held at arm's length on an apron at
midday, where low-contrast grey is invisible to everybody, and roughly one man in
twelve cannot separate the red dot from the green one.

```bash
BASE=http://localhost:3000 node tests/a11y.js
```

It computes the contrast of every ink step against every surface it can land on,
in **both** themes, from the tokens as the browser actually resolves them — not
from the hex values in the stylesheet — and drives **every** screen looking for
a control nobody could name, a field nobody could label, a missing landmark or
heading, and colour carrying meaning on its own.

On its first run it found: no `main` landmark anywhere, no `h1` on seven of the
eight screens, no skip link, two unlabelled fields on Follow-up, seven status
dots that said nothing at all, and four light-theme tokens below WCAG AA — two
of them at 2.34:1 and 3.23:1, used for 9px hint text.

**The screen list is discovered, not written down** (28 September 2026). It was
a hand-written array of nine paths and it stayed at nine while the app grew to
eleven: the safety register shipped without ever being driven by this suite, and
the interview register would have shipped the same way the next day. Nothing
failed, because nothing ran. Adding the two of them turned up six real defects —
each screen had an unnamed capture field, an unlabelled one, and a second `h1`
competing with the shell's. Every screen here is a directory under
`src/app/(app)` with no route parameters, so the suite now reads the routes off
the filesystem and a screen added tomorrow is covered the moment it exists.

It still only drives each screen in its **empty** state. A register with a
record open exposes controls this suite never reaches, and the aria-labels on
those were added by reading rather than by failing a test.

The dot assertion is the one worth understanding. A small round span passes if it
says what its colour means, **or** if it is marked `aria-hidden` *and the row it
sits in says the state in words anyway* — a green dot beside "23 findings" is a
second reading of something already written. `aria-hidden` on its own is not a
pass; that would let any dot be silenced with one attribute, which is the exact
failure the assertion exists to catch.

## `sheet.test.mjs`

Guards the accessible-dialog mechanism `src/components/ui/Sheet.tsx` and
`src/components/SharedSheet.tsx` share: a title linked to the dialog with
`aria-labelledby`, initial focus into the dialog on open (without fighting
the `autoFocus` two of this app's own callers of `Sheet.tsx` already put on
a specific field), a Tab trap that wraps at both ends, Escape closing it, and focus
returned to whatever opened it when it closes.

```bash
node tests/sheet.test.mjs
```

Source-read, like the rest of this directory's coverage of UI call sites.
The mechanism itself lives once, in `src/lib/dialogFocus.ts`, used by both
sheets — so most of what this suite guards is that drift: a second,
hand-rolled `keydown` listener creeping back into either one instead of
both calling the one shared hook. The real Tab-wrap, Escape and focus-return
behaviour was driven in a live browser for this pass with Playwright, the
same way every other suite in this directory that needs a real DOM is; a
static read cannot click a backdrop or watch `document.activeElement` move,
only catch the source regressing.

## `exports.test.mjs`

Runs `registerSheet()`, `closureSheet()` and `photographsSheet()` from
`src/lib/exports.ts` — the actual functions that build the exported workbook
— for fields that were wired into `store.ts`, the UI and `sharepoint.ts`'s
portal sync but never reached the workbook itself: `Response.fieldCompliance`,
`Verification.evidenceRequested`/`discussionLog`/`evidencePending`, and
(PR #148's own gap) `Verification.attachments` — the photographs an auditor
attaches directly on the Follow-up/Closure screen, which had no
Photographs/Photograph files/Photograph captions columns on the Closure sheet
and no rows at all on the consolidated Photographs sheet. Real execution, not
a source-regex: a column that exists but reads the wrong field, or quietly
overwrites a sibling column, is a bug a text search for the field's name
would call "fixed" while it is still wrong.

```bash
node --import ./tests/alias.mjs tests/exports.test.mjs
```

Reads cells back by column HEADER, not position, so a column rename or
reorder fails the test loudly instead of silently comparing against the
wrong index. Confirms `fieldCompliance` sits in its own "Field compliance"
column, independent of (and never folded into) the existing Status column;
that a blank/unanswered value renders blank, the sheet's own convention; that
`discussionLog` is flattened with the exact same `flattenProgress()`
`sharepoint.ts` already uses for it, not a second implementation; and that
`evidencePending` renders blank when unset, same absent-means-false
convention as every other optional flag in this workbook.

## `field-wide-detail.test.mjs`

Guards Inspection's list+detail side-by-side at `lg` (1024px) and up —
desktop/tablet redesign, the deferred item. The risk the brief itself named:
the Sheet modal (narrow/medium widths) and the new inline `WideCheckPane`
(wide widths) are two different wrappers around the same check's fields, and
a hand-copied second version of those fields in one of the two is exactly
how the two drift the first time either gets a new field and nobody
remembers the other. So this reads the source for the single extraction
(`selectedDetail`, built once) and for both wrappers consuming that same
object, rather than re-asserting the fields themselves — those were moved,
not retyped, and every field this screen has always carried is still
covered by whatever already exercised the Sheet before this round (and by
the live round trip below).

```bash
node tests/field-wide-detail.test.mjs
```

Source-read, like `findings-mobile-nav.test.mjs` covers the same kind of
breakpoint-driven mode switch on the Findings screen, and for the same
reason: the browser-suite lane in `run-all.sh` is a fixed, hand-curated list
of thirteen, and adding a fourteenth for one screen's one behaviour was a
bigger footprint than this round's change needed. The breakpoint itself
(1024px matchMedia, gating which of the Sheet/`WideCheckPane` mounts — never
both), the selection-updates-in-place guarantee (`selectedDetail` reads
`openItem` fresh every render, so there is no second "which item is open in
the wide pane" state to fall out of sync with it) and the untouched narrow
row-tap handler were all also driven in a live browser with Playwright for
this round: a pixel diff against this branch's own pre-round screenshots at
768×1024 and 390×844 (light and dark) came back identical in light mode and
differed only by pre-existing font-antialiasing jitter in dark mode —
confirmed as jitter, not a regression, by diffing two screenshots of the
*same* build taken moments apart and finding the identical pixel count — and
a real save/read-back round trip through both the new wide inline pane and
the existing narrow modal, each confirmed to persist and survive a reload.
A static read cannot do either of those; it can only catch the source
regressing afterward.

## `graph.test.mjs`

Runs `isRetryable()` from `src/lib/graph.ts` — the one decision `call()`'s
retry loop defers to — directly. `ensureFolder` sends its folder-create with
`conflictBehavior: "fail"` and reads a 409 there as "already exists, success"
per `isRetryableStatus`'s own comment, deliberately excluded from status-based
retry; but the message-based fallback (`RETRYABLE_MESSAGE`) matched Microsoft
Graph's actual wording for that same case, "The specified item name already
exists.", regardless of status — so that 409 was retried up to `MAX_ATTEMPTS`
times with growing backoff before `ensureFolder`'s own `.catch()` read the
eventual throw as success anyway.

```bash
node --experimental-transform-types --import ./tests/alias.mjs tests/graph.test.mjs
```

The fix is scoped to the one call site, not to the status code: `updateItem`'s
list-write conflicts and `uploadEvidence`'s file-PUT races are both genuine
409s with no success path of their own, and rely on this exact message
fallback to retry at all. Part 1 runs `isRetryable()` against both flavours
of 409 — `ensureFolder`'s own ("name already exists", opted out) and the
others' (same message, or "resource has changed", opted in) — and against
the untouched status-based cases (429/503/509/412) and a non-retryable one
(404). Part 2 reads the source for what a return value cannot express: that
`ensureFolder`'s own call is the one that opts out, that `call()` defers to
`isRetryable()` rather than a reimplementation, and that no other call site
was accidentally widened to opt out too.

## Exit status

Every suite exits non-zero if any assertion failed. Check the status, not the
output — `for f in tests/*; do node $f; done` reports the status of the loop,
not of the suites, and will happily report success over a red one.

`e2e.js` was the exception until it was fixed: it exited 0 whatever happened, so
a genuinely broken run read as green to anything that checked. It no longer does.

## Sandbox egress

Fonts load from `fonts.googleapis.com` at runtime (see `src/app/layout.tsx`),
which an offline sandbox cannot reach. `e2e.js` excludes failed resource loads
from that host, and only that host, from its page-error assertion — the page
renders in its fallback stack and the app is unaffected. Any other resource
failing to load is still a real error.

The transcription service (`api.elevenlabs.io`) is likewise unreachable from a
sandbox, so `api/transcribe`'s success path is the one branch in this repo that
has never been executed. Its failure branches — no key, no audio, oversized,
unreachable upstream, empty result — all have coverage.
