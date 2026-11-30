import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* "COMPLIANT, EVIDENCE PENDING" — THE TAG, AND THE INVARIANT UNDER IT.
 *
 * Sarel, 2026-09-12: "add a button for compliant, evidence pending. i will
 * still define the logic for this button, for now just add it as a tag to note
 * that from the explanation ACSA's explanation is that they are compliant but
 * need to be verified when they submit the evidence" — and, a minute later,
 * "we can maybe later use this tag to generate an RFI to request the
 * information".
 *
 * That second sentence is what these assertions are really protecting. A tag
 * that only exists in the UI is decoration; a tag an RFI gets generated from
 * has to be a recorded field that reaches the workbook and that cannot be left
 * behind by a changed answer. Three ways it could go wrong:
 *
 * ONE: someone "tidies" it into a fifth Compliance token. That would look
 * cleaner and would fall through every count, rating, export and completion
 * rule that switches on the four — each one a place a check silently stops
 * being counted. The union is asserted to still have exactly four members.
 *
 * TWO: the flag gets written somewhere other than setCompliance, and drifts
 * onto a non-compliance. "Evidence pending" against a non-compliant answer is
 * not a statement anybody made, and an RFI list built from it would ask ACSA
 * for proof of a failure. One entry point, asserted.
 *
 * THREE: it never reaches the export, so the RFI cannot be generated from the
 * workbook at all — which was the entire point of recording it.
 *
 * REVERSED, IN PART, 2 October 2026. Sarel: "On the checks page we have an
 * option for compliant pending evidence, i want to remove that option." The
 * button is gone from the check screen — STATUSES below carries three rows,
 * not five, and there is no longer any UI path to tag a NEW check "evidence
 * pending" at all (replaced by the separate, more expressive Evidence status
 * panel — see tests/evidencestatus.test.mjs). What this suite keeps guarding
 * is everything the removal must NOT touch: every audit already captured with
 * the old tag still has a real `evidencePending` field, still counts as "C",
 * still generates its row on the Evidence request sheet, and still reaches
 * ACSA's portal with the same words — an in-flight audit does not lose its
 * RFI trail because the button that used to set the flag was retired. */

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(here, "..", p), "utf8");

let fail = 0;
const log = [];
const ok = (n, c, x = "") => {
  if (c) {
    log.push(`PASS  ${n}`);
  } else {
    fail++;
    log.push(`FAIL  ${n}${x ? `  [${x}]` : ""}`);
  }
};

const types = read("src/lib/types.ts");
const store = read("src/lib/store.ts");
const exports_ = read("src/lib/exports.ts");
const detail = read("src/components/CheckDetail.tsx");
/* build prompt 7 (22 Nov 2026): /field is now a redirect; the field screen's
   own Outcome control moved to walk/page.tsx unchanged. */
const field = read("src/app/(app)/walk/page.tsx");

/* ---- ONE: it is a flag, not a fifth Compliance token ------------------- */

const union = types.match(/export type Compliance = ([^;]+);/);
ok("Compliance is still declared as a union", !!union);
const members = (union?.[1] ?? "").split("|").map((m) => m.trim().replace(/"/g, ""));
ok(
  "COMPLIANCE STILL HAS EXACTLY FOUR TOKENS — evidence-pending is not a fifth",
  members.length === 4 && ["C", "NC", "N/A", "NV"].every((m) => members.includes(m)),
  members.join(",")
);

ok(
  "Response carries evidencePending, and it is optional so no record needs migrating",
  /evidencePending\?: boolean;/.test(types)
);
ok(
  "and the type says why it is a flag rather than a token",
  /not a fifth `Compliance`|NOT A FIFTH/i.test(types)
);

/* ---- TWO: one entry point, and the flag can only ride "C" ------------- */

ok(
  "setCompliance takes the flag",
  /setCompliance: \(checkId: string, c: Compliance \| null, evidencePending\?: boolean\)/.test(
    store
  )
);
ok(
  "AND IT REFUSES TO SET THE FLAG ON ANYTHING BUT \"C\"",
  /evidencePending: c === "C" \? evidencePending : false/.test(store)
);
ok(
  "emptyResponse declares it, so a fresh response is explicit rather than undefined",
  /evidencePending: false,/.test(store)
);

/* Nothing may WRITE the field except the guard — a second writer is how it
   would drift onto a non-compliance without passing the `c === "C"` test.
   Counting bare mentions would count the doc comment and the parameter; this
   counts object keys, of which exactly two are legitimate: emptyResponse's
   `false`, and the guarded write itself. */
const storeWrites = [...store.matchAll(/^\s*evidencePending: /gm)].map((m) => m[0].trim());
ok(
  "THE STORE WRITES evidencePending IN EXACTLY TWO PLACES — the guard and the empty response",
  storeWrites.length === 2,
  `${storeWrites.length} writes`
);

/* And nowhere else in the app may write it at all: every screen has to go
   through setCompliance, which is what makes the invariant hold. */
const strayWriters = ["src/components/CheckDetail.tsx", "src/app/(app)/walk/page.tsx"].filter(
  (f) => /patch\([^)]*evidencePending/.test(read(f))
);
ok(
  "and no screen patches it behind setCompliance's back",
  strayWriters.length === 0,
  strayWriters.join(",")
);

/* ---- the screen, 2 October 2026: the button is gone -------------------- */

ok(
  "the check screen no longer offers it as its own button",
  !/label: "Compliant, evidence pending"/.test(detail)
);
ok(
  "and selection is decided by compliance alone now — there is no second flag left to agree with it",
  /compliance === s\.key;/.test(detail) && !/!!s\.pending/.test(detail)
);
/* THE SHORTCUTS AN AUDITOR HAS ALREADY LEARNED DO NOT MOVE.
   The first cut indexed STATUSES by position, which put the new option on 2
   and pushed Non-compliant to 3 — tests/shared.js drives compliance by
   keyboard and annotates press("2") as Non-compliant, which is how it was
   caught. A shortcut that quietly changes meaning is the fastest way to file
   a wrong answer against a check. Removing hotkeys 4 and 5 outright (rather
   than reassigning them) was what kept that promise then: 1, 2 and 3 mean
   exactly what they always meant.

   19 Nov 2026 — a fourth button is back (Sarel: "add 'require evidence to
   verify' as an additional option"), and it claims "6", not the retired
   "4" or "5" — 4 used to mean "Compliant, evidence pending", a genuinely
   different answer, so reclaiming it for this would be exactly the stale-
   muscle-memory accident the October removal existed to prevent. The
   promise now reads: 1-3 never move, and nothing reuses a number that
   used to mean something else. */
ok(
  "NON-COMPLIANCE IS STILL KEY 2, and the new NV verdict claims 6, never the retired 4/5",
  /hotkey: "1",[\s\S]{0,200}label: "Discussed – no issues",/.test(detail) &&
    /hotkey: "2",[\s\S]{0,80}label: "Non-compliance"/.test(detail) &&
    /hotkey: "3",[\s\S]{0,80}label: "Not applicable"/.test(detail) &&
    !/hotkey: "4"/.test(detail) &&
    !/hotkey: "5"/.test(detail) &&
    /key: "NV",\s*hotkey: "6"/.test(detail) &&
    !/label: "Not available"/.test(detail)
);
ok(
  "and the handler finds the key by its declared hotkey, never by array position",
  /STATUSES\.find\(\(x\) => x\.hotkey === e\.key\)/.test(detail) &&
    !/STATUSES\[Number\(e\.key\)/.test(detail)
);

ok(
  "the number keys set only the compliance token now — there is no flag left to carry",
  /setCompliance\(check\.id, on \? null : hit\.key\);/.test(detail) &&
    !/hit\.pending/.test(detail)
);
/* THEN: the verdict and qualifier groups were two separate STATUSES.filter()
   calls, each feeding its own row — still ONE list, just filtered twice.
   THEN (30 Sep): Sarel — "make these buttons smaller. this should all fit
   in one row." The two filters collapsed into a single STATUSES.map(), no
   filtering at all above lg (1024px).
   NOW (2 Oct): the lg-only grid is gone too — see tests/checkscreen.test.mjs
   for the full reasoning. The invariant this guards — render and keyboard
   sourcing from the same array — holds even more directly now that there is
   only one shape, not two, to drift out of step. */
ok(
  "and the row is rendered by mapping STATUSES directly, so the keyboard and the screen cannot disagree",
  /STATUSES\.map\(\(st\) => \{/.test(detail) &&
    (detail.match(/^export const STATUSES/gm) ?? []).length === 1
);

/* ---- THEN (7 Oct): the field screen carried the tag when it confirmed the
   same verdict — because it WAS the same verdict, both screens writing
   `compliance`. REVERSED, 20 Oct 2026 — Sarel: "the compliances on the
   inspections page is a seperate compliance field th[a]n what is on the
   checks page... should not pull through to the other page." The field
   screen now writes its own `Response.fieldCompliance`
   (`setFieldCompliance`), never `compliance`/`evidencePending` at all — so
   there is no tag left on this axis to carry, and nothing on it should
   touch the Checks screen's RFI flag either way. */

ok(
  "the field screen's own Outcome control writes fieldCompliance, through its own action",
  /value=\{r\?\.fieldCompliance \?\? null\}/.test(field) &&
    /setFieldCompliance\(c\.id, nextOutcome\)/.test(field)
);
ok(
  "and it never calls setCompliance or touches evidencePending — the two screens' verdicts cannot drift into each other",
  !/setCompliance\(/.test(field) && !/evidencePending/.test(field)
);

/* ---- THREE: it reaches the workbook, or no RFI can be generated ------- */

ok(
  "the responses sheet has its own Evidence pending column",
  /header: "Evidence pending"/.test(exports_)
);
ok(
  "and a row says it in words rather than a bare yes",
  /r\?\.evidencePending \? "ACSA says compliant — evidence still to be produced"/.test(exports_)
);
ok(
  "the status cell is left reading exactly \"Compliant\", so existing filters and counts still work",
  /C: "Compliant",/.test(exports_) &&
    /r\?\.compliance \? STATUS_WORD\[r\.compliance\] : ""/.test(exports_)
);
ok(
  "the discipline summary counts how many each discipline owes",
  /header: "of which evidence pending"/.test(exports_) &&
    /r\.compliance === "C" && r\.evidencePending/.test(exports_)
);

/* ---- the tools moved into the observation box ------------------------- */

ok(
  "compose, draft and the mic are inside the observation box",
  /aria-label="Compose from taps"/.test(detail) &&
    /aria-label={thinking === "observation" \? "Drafting…" : "Draft with AI"}/.test(detail) &&
    /<VoiceNoteButton\s+inline/.test(detail)
);
ok(
  "the textarea reserves room for them rather than running text underneath — 260px, not 164px or 248px, widened once Sarel reported the recording mic's own expanded state (clock + Discard) sitting on top of already-typed text, plus slack for a long recording's timer gaining a second minute digit",
  /pr-\[260px\]/.test(detail) && !/pr-\[164px\]/.test(detail) && !/pr-\[248px\]/.test(detail)
);
/* A DECISION OF SAREL'S THAT HE LATER REVERSED, TWICE: "remove the paperclip
   and photo icon, introduce them in the evidence section — all photos and
   evidence will be uploaded in the evidence section." Photo kept its own
   44px target in this bar for exactly the reason below while compose/draft/
   the mic moved into the observation box; it then moved again, into the
   Evidence status panel, so the bar carried it not at all — and came back a
   third time, 31 October 2026, inline beside the mic, when the field-capture
   mobile pass found that tab switch costing real seconds against a
   ten-second-per-item budget. Still also in Evidence status (File stayed
   there too) — one photo, reachable from either place now. */
ok(
  "PHOTO IS IN BOTH PLACES NOW: INLINE IN THE PINNED BAR, AND IN EVIDENCE STATUS",
  /<PhotoButton/.test(detail) && /<PhotoButton\s+inline/.test(detail)
);
ok(
  "the inline mic is a distinct base class, not a Tailwind override gamble",
  /const TAP_INLINE =/.test(read("src/components/Capture.tsx"))
);
ok(
  "and a recording still shows its clock inline rather than clipping it",
  /inline\s*\?\s*formatDuration\(rec\.elapsed\)/.test(read("src/components/Capture.tsx"))
);

/* ------------------------- THE FOURTH WAY IT COULD GO WRONG ---------------
 *
 * FOUR: it reaches the workbook but not the ONE SHEET somebody chases records
 * from. The Evidence request sheet was driven by evidencePicked alone, so a
 * check flagged pending without a named record produced no row at all — the
 * register of what TPJV still owes ACSA leaving out exactly the checks it was
 * told were outstanding. And the portal got a bare "C" for the same check,
 * which on ACSA's side is indistinguishable from a record in hand. */

const exportsSrc = read("src/lib/exports.ts");
const sheet = exportsSrc.slice(
  exportsSrc.indexOf("export function evidenceRequestSheet"),
  exportsSrc.indexOf("export function systemsSheet")
);

ok(
  "THE EVIDENCE REQUEST SHEET READS THE PENDING FLAG, not only what was picked",
  /evidencePending/.test(sheet),
  "an RFI generated from this sheet is the tag's whole purpose"
);
ok(
  "a check flagged pending with nothing picked still gets a row",
  /if \(r\.evidencePending\) \{[\s\S]{0,400}rows\.push/.test(sheet),
  "most auditors tap the flag in the bottom bar and never open the evidence tab"
);
ok(
  "and the row says the record was not named rather than guessing which one",
  /Not named/.test(sheet)
);
ok(
  "the State column distinguishes pending from a record already requested",
  /Compliant on the auditor's assessment/.test(sheet) && /Outstanding/.test(sheet)
);

const spSrc = read("src/lib/sharepoint.ts");
ok(
  "THE PORTAL IS TOLD, and still only ever sees the four compliance tokens",
  /EVIDENCE PENDING/.test(spSrc) &&
    /compliance: r\.compliance,/.test(spSrc),
  "a fifth token in ACSA's list would be Squawk inventing their vocabulary"
);

console.log(log.join("\n"));
if (fail) {
  console.log(`\n${fail} FAILURES`);
  process.exit(1);
}
console.log("\nEVIDENCE PENDING OK");
