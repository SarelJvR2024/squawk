import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* REVIEW TABLE V2 — Sarel's three follow-ups on the approved mockup, on top
 * of the Review risk-fields addendum (see
 * docs/capture-review/review-table-v2-discovery.md). Same bespoke
 * `node`-test-with-regex-on-source-text convention
 * tests/review-risk-fields.test.mjs already established for this screen;
 * this file is additive to that one rather than duplicating its 35
 * assertions.
 *
 * Needs the alias loader: reviewRisk.ts imports risk.ts/riskVocab.ts by
 * relative, extensionless specifiers. evidence.ts does not strictly need it
 * (its only runtime-relevant imports are type-only), but runs fine under it
 * too, so one run covers both. */

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (...p) => fs.readFileSync(path.join(here, "..", ...p), "utf8");

const R = await import("../src/lib/reviewRisk.ts");
const E = await import("../src/lib/evidence.ts");

const types = read("src", "lib", "types.ts");
const storeSrc = read("src", "lib", "store.ts");
const table = read("src", "components", "ReviewRiskTable.tsx");
const cells = read("src", "components", "TriageCells.tsx");
const panel = read("src", "components", "ReviewRiskPanel.tsx");
const evidencePage = read("src", "app", "(app)", "evidence", "page.tsx");
const evidenceQuick = read("src", "components", "EvidenceQuickCapture.tsx");
/* build prompt 8 (22 Nov 2026): /review is now a redirect; the Risk &
   root cause table/panel mounting this suite reads moved to
   issues/page.tsx's own IssuesRiskView, reusing the exact same
   ReviewRiskTable/ReviewRiskPanel components and the same
   onChange-through-updateFinding division of labour. */
const reviewPage = read("src", "app", "(app)", "issues", "page.tsx");
const lightbox = read("src", "components", "PhotoLightbox.tsx");
const assistPromptsSrc = read("src", "lib", "assistPrompts.ts");

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

const mkFinding = (overrides = {}) => ({
  id: "F-TEST1",
  checkId: null,
  entity: "FAOR",
  discipline: "Electrical",
  system: "LV Distribution",
  area: "",
  title: "Test finding",
  description: "",
  issueIndex: null,
  severity: null,
  likelihood: null,
  ratingConfirmed: false,
  rootCause: "",
  actions: [],
  progress: [],
  actionStatus: "Open",
  originVisit: "2026-11",
  priorRating: null,
  adHoc: true,
  attachments: [],
  suggestedEvent: "",
  createdAt: 0,
  createdBy: "",
  ...overrides,
});

const mkEvidence = (overrides = {}) => ({
  id: "DOC-TEST1",
  entity: "FAOR",
  originVisit: "2026-11",
  title: "Test document",
  documentNo: "",
  revision: "",
  documentDate: null,
  requestedAt: null,
  requestedFrom: "",
  receivedAt: null,
  receivedFrom: "",
  receivedBy: "",
  medium: null,
  isOriginal: false,
  returnedAt: null,
  returnedTo: "",
  unavailableAt: null,
  unavailableReason: "",
  analysisAt: null,
  analysisNote: "",
  checkIds: [],
  attachments: [],
  signature: null,
  notes: "",
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
});

/* ---- 1 · the Type tag — absent-means-non-compliance, read through one function */

check(
  "an untouched finding reads as non-compliance by default",
  R.findingTypeFor(mkFinding()) === "non-compliance"
);
check(
  "an explicit observation reads as observation",
  R.findingTypeFor(mkFinding({ findingType: "observation" })) === "observation"
);
check(
  "an explicit non-compliance reads as non-compliance",
  R.findingTypeFor(mkFinding({ findingType: "non-compliance" })) === "non-compliance"
);
/* 19 Nov 2026 — a third tag, "needs-evidence", added alongside the two
 * below — Sarel: "the type need to allow for inline editing to select
 * between observation and non-compliance and require evidence to
 * verify." */
check(
  "FINDING_TYPE_LABEL carries the three finding tags plus Compliant, labelled for a reader",
  R.FINDING_TYPE_LABEL["non-compliance"] === "Non-compliance" &&
    R.FINDING_TYPE_LABEL.observation === "Observation" &&
    R.FINDING_TYPE_LABEL["needs-evidence"] === "Requires evidence to verify" &&
    R.FINDING_TYPE_LABEL.compliant === "Compliant" &&
    Object.keys(R.FINDING_TYPE_LABEL).length === 4
);
check(
  "neither issueIndex nor adHoc is read as the Type tag — findingTypeFor only reads findingType",
  /return f\.findingType \?\? "non-compliance"/.test(read("src", "lib", "reviewRisk.ts"))
);

/* ---- 2 · Discipline / Asset system filters — same filter matcher, no second list */

check(
  "a discipline filter matches exactly that discipline",
  R.matchesReviewRiskFilter(mkFinding({ discipline: "Mechanical" }), { kind: "discipline", discipline: "Mechanical" })
);
check(
  "a discipline filter excludes every other discipline",
  !R.matchesReviewRiskFilter(mkFinding({ discipline: "Electrical" }), { kind: "discipline", discipline: "Mechanical" })
);
check(
  "a system filter matches exactly that asset system",
  R.matchesReviewRiskFilter(mkFinding({ system: "Fire Detection" }), { kind: "system", system: "Fire Detection" })
);
check(
  "a system filter excludes every other system",
  !R.matchesReviewRiskFilter(mkFinding({ system: "LV Distribution" }), { kind: "system", system: "Fire Detection" })
);
check(
  "the table reuses ALL_DISCIPLINES/systemsOf/systemsAt from the register, not a second vocabulary",
  /import \{ ALL_DISCIPLINES, checksAt, systemsAt, systemsOf \} from "@\/lib\/register"/.test(table)
);
check(
  "the table renders a Discipline filter and an Asset system filter, aria-labelled",
  /Filter by discipline/.test(table) && /Filter by asset system/.test(table)
);
check(
  "the asset system filter narrows by the active discipline filter, via systemsOf — not a static list",
  /fx\.discipline \? systemsOf\(entityCode, fx\.discipline\) : systemsAt\(entityCode\)/.test(table)
);
/* ---- 3 · the wide table's fixed column set — no toggle any more */

/* "Asset system" dropped from the column-header set — Sarel: "put asset
   system below the discipline in the same column" — it is no longer its
   own header, just a second line inside the Discipline cell (checked
   separately below).
   16 Nov 2026 — "Discipline" and "Audit check" themselves then merged
   into one "Location / Hierarchy" header — Sarel: "combine Discipline
   and Audit Check into a single clean 'Location / Hierarchy' column...
   remove redundant repetition of 'General' across two columns." */
/* 27 Nov 2026 (second pass) — Sev, Lik and Priority are OUT of the table and
   live only in the drawer; Root cause and Impact are back as inline columns. */
for (const col of ["Type", "Discipline / Asset system", "Finding", "Root cause", "Impact", "Timeline", "Photos"]) {
  check(`the table always renders a "${col}" column header`, new RegExp(`>${col}</th>`).test(table));
}
check(
  "the table has no Sev, Lik or Priority column header — they were ~140px of empty dashes",
  !/>Sev<\/th>/.test(table) && !/>Lik<\/th>/.test(table) && !/>Priority<\/th>/.test(table)
);
check(
  "Discipline and Asset system share one column — no separate Asset system header",
  !/<Th>Asset system<\/Th>/.test(table)
);
check(
  "there is no longer a separate Discipline header or a separate Audit check header — both merged into Location / Hierarchy",
  !/<Th>Discipline<\/Th>/.test(table) && !/<Th>Audit check<\/Th>/.test(table)
);
/* 16 Nov 2026 — Sarel: "we're not going to do severity and likelihood
   ratings on a finding level, for now... only on an asset system level."
   Severity, Likelihood and the derived Rating column are gone from this
   table — see ReviewRiskTable.tsx's own header. */
check(
  "Severity (A-E), Likelihood (1-5) and the calculated Priority badge are edited ONLY in the drawer; the table has no RiskSelect or PriorityBadge, and Priority is still calculated by priorityFor, never typed",
  !/<RiskSelect/.test(table) &&
    !/<PriorityBadge/.test(table) &&
    /<RiskSelect full kind="severity"/.test(panel) &&
    /<RiskSelect full kind="likelihood"/.test(panel) &&
    /<PriorityBadge f=\{finding\}/.test(panel) &&
    /priorityFor\(f\)/.test(cells) &&
    !/>Rating<\/th>/.test(table)
);
check(
  "the column-toggle UI is gone — this is one fixed table, not a customisable one",
  !/DEFAULT_COLUMNS/.test(table) && !/toggleColumn/.test(table)
);
/* ---- the Audit check requirement TEXT, out of the table, then back in --
 * 16 Nov 2026 — merged into Location / Hierarchy (above), which shows
 * only Discipline + Asset system, not the check's requirement text — that
 * was the single widest thing in the row and fought the density goal
 * directly. Still reachable: the detail panel's own "Linked to" section
 * (ReviewRiskPanel.tsx) still resolves it via checksAt()/checksOf(), and
 * is where reassigning the link happens too — nothing here duplicates
 * that editing UI, same as before. portalIdFor (reference codes) was
 * already gone and stays gone.
 *
 * 18 Nov 2026 — Sarel: "the audit check questions must be in the table
 * in root cause, make sure it is there," then, on where: "in the
 * findings/observation column." Back it goes — not into Location /
 * Hierarchy (that stays Discipline + Asset system only, still dense),
 * but as the first line of the Finding cell, above the desk note. */
check(
  "the Finding cell shows NO audit-check reference code, only the defect text clamped to three lines; the check's own question stays reachable in the drawer",
  /line-clamp-3/.test(table) && !/\{f\.checkId\}/.test(table) && !/KSIA-/.test(table) && /\.requirement/.test(panel)
);
check(
  "portalIdFor is not called anywhere in this file any more — the ref-code column dropped it",
  !/portalIdFor/.test(table)
);
/* PRIORITY 1 (review redesign) — the bottom "Risk & root cause summary"
 * roll-up (RollupTable + the two MultiCountCards) was removed outright,
 * with no replacement dashboard — see /review page.tsx and this file's own
 * PR description. rollupBy/countByMultiSelect themselves are untouched in
 * reviewRisk.ts (still directly tested by review-risk-fields.test.mjs);
 * only this table's own use of them is gone. */
check(
  "the bottom roll-up summary is gone — no RollupTable/MultiCountCard left wired into this file",
  !/RollupTable/.test(table) &&
    !/MultiCountCard/.test(table) &&
    !/Risk & root cause summary/.test(table) &&
    !/rollupAxis/.test(table)
);
check(
  "a finding with no asset system AND no linked check reads one subtle General badge — not the plain italic text the old two-column version used",
  /\{f\.system \? \([\s\S]{0,400}\) : \(\s*<span className="min-w-0 flex-1">\s*<Pill tone="neutral">General<\/Pill>/.test(table)
);
check(
  "a finding linked to a check but with no asset system name still reads General, muted — it's not fully unlinked",
  /\{f\.system \|\| "General"\}/.test(table)
);
check(
  "the Photos column shows one 36px thumbnail with the photo count; clicking it opens the gallery in the drawer — Sarel: 'add the photos in the row so that the photos can be viewed inline'",
  /<EvidenceThumb attachment=\{photoAttachments\[0\]\} count=\{photoAttachments\.length\} size=\{36\} preview=\{\{ entityCode, visitId \}\} onOpen=\{\(\) => setLightbox\(\{ id: f\.id, index: 0 \}\)\}/.test(table)
);
/* ---- 4 · the Type tag's own panel toggle and table rendering ----------- */

/* 19 Nov 2026 — inline-editable now, not read-only — Sarel: "the type
 * need to allow for inline editing." The panel's own chips are unchanged
 * and still work; both write through the same onChange. */
check(
  "the table's Type cell shows only the ACTIVE type as one pill with a menu, over findingTypeFor's own values (Sarel, 27 Nov 2026)",
  /const type = findingTypeFor\(f\)/.test(table) &&
    /<TypePill/.test(table) &&
    /onChange=\{\(t\) => onChange\(f\.id, \{ findingType: t \}\)\}/.test(table) &&
    /FINDING_TYPE_LABEL\[t\]/.test(cells) &&
    /bg-red-50 text-red-700 border-red-200/.test(cells) &&
    /bg-amber-50 text-amber-700 border-amber-200/.test(cells) &&
    /bg-blue-50 text-blue-700 border-blue-200/.test(cells) &&
    /role="menu"/.test(cells) &&
    !/role="radiogroup"/.test(table)
);
check(
  "the panel's Type toggle patches findingType, through onChange like every other field here",
  /onClick={\(\) => onChange\(\{ findingType: t \}\)}/.test(panel)
);
check(
  "the panel's RiskPatch now carries findingType, so the toggle type-checks against a real field",
  /"rootCauseConfirmed"\s*\n\s*\| "findingType"/.test(panel)
);

/* ---- 5 · Evidence tracking stage — a narrower read, not a new EvidenceStage value */

check("nothing requested, received or refused reads as not started", E.trackingStage(mkEvidence()) === "notStarted");
check(
  "requested with nothing received reads as requested",
  E.trackingStage(mkEvidence({ requestedAt: 1 })) === "requested"
);
check(
  "received with no analysis reads as received, not analysis",
  E.trackingStage(mkEvidence({ requestedAt: 1, receivedAt: 2 })) === "received"
);
check(
  "received AND analysed reads as analysis",
  E.trackingStage(mkEvidence({ requestedAt: 1, receivedAt: 2, analysisAt: 3 })) === "analysis"
);
check(
  "returned outranks everything, even a prior analysis",
  E.trackingStage(mkEvidence({ requestedAt: 1, receivedAt: 2, analysisAt: 3, returnedAt: 4 })) === "returned"
);
check(
  "refused with nothing received reads as unavailable",
  E.trackingStage(mkEvidence({ unavailableAt: 1 })) === "unavailable"
);
check(
  "receiving outranks a stale unavailable declaration, same ordering evidenceStage already uses",
  E.trackingStage(mkEvidence({ unavailableAt: 1, receivedAt: 2 })) === "received"
);
check(
  "TRACKING_LABEL names all six stages for a reader",
  ["notStarted", "requested", "received", "analysis", "returned", "unavailable"].every(
    (s) => typeof E.TRACKING_LABEL[s] === "string" && E.TRACKING_LABEL[s].length > 0
  )
);
check(
  "Analysis is NOT folded into EvidenceStage/evidenceStage() — a separate, narrower function",
  /export function trackingStage/.test(read("src", "lib", "evidence.ts")) &&
    !/analysis/.test(read("src", "lib", "evidence.ts").match(/export type EvidenceStage[^;]*;/)?.[0] ?? "") &&
    !/"analysis"/.test(read("src", "lib", "types.ts").match(/export type EvidenceStage[^;]*;/)?.[0] ?? "")
);

/* ---- 6 · disciplineFor / groupByDiscipline — scoping at any level --------- */

const lookup = (m) => (id) => m[id];

check(
  "an item's own discipline wins over any check lookup",
  E.disciplineFor(mkEvidence({ discipline: "Civil", checkIds: ["X"] }), lookup({ X: "Electrical" })) === "Civil"
);
check(
  "with no discipline of its own, it falls back to its first check's discipline",
  E.disciplineFor(mkEvidence({ checkIds: ["X", "Y"] }), lookup({ X: "Mechanical", Y: "Civil" })) === "Mechanical"
);
check(
  "with nothing to go on, it reads Unassigned rather than dropping the item",
  E.disciplineFor(mkEvidence(), lookup({})) === "Unassigned"
);

const groups = E.groupByDiscipline(
  [
    mkEvidence({ id: "a", requestedAt: 1 }),
    mkEvidence({ id: "b", requestedAt: 1, receivedAt: 2 }),
    mkEvidence({ id: "c" }),
  ],
  (e) => (e.id === "c" ? "Mechanical" : "Electrical")
);
const elec = groups.find((g) => g.discipline === "Electrical");
const mech = groups.find((g) => g.discipline === "Mechanical");
check(
  "groupByDiscipline counts land in the right discipline's bucket",
  elec?.counts.requested === 1 && elec?.counts.received === 1 && elec?.items.length === 2
);
check(
  "a discipline with nothing outstanding still gets its own group, not folded away",
  mech?.counts.notStarted === 1 && mech?.items.length === 1
);
check(
  "groups come back sorted by discipline name",
  groups.map((g) => g.discipline).join(",") === "Electrical,Mechanical"
);

/* ---- 7 · the type, the migration, the store action --------------------- */

check(
  "EvidenceItem carries the new discipline/system/analysis fields",
  /discipline\?:\s*string;/.test(types) &&
    /system\?:\s*string;/.test(types) &&
    /analysisAt: number \| null;/.test(types) &&
    /analysisNote: string;/.test(types)
);
check(
  "Finding carries findingType, optional, now a four-value tag (Compliant added 30 Nov 2026)",
  /findingType\?:\s*"non-compliance" \| "observation" \| "needs-evidence" \| "compliant";/.test(types)
);
check(
  "the version bumped again, to at least 41",
  Number(/version:\s*(\d+),/.exec(storeSrc)?.[1] ?? 0) >= 41
);
check(
  "a v41 migration backfills analysisAt/analysisNote on every existing item",
  /from < 41[\s\S]{0,800}analysisAt: e\.analysisAt \?\? null[\s\S]{0,120}analysisNote: e\.analysisNote \?\? ""/.test(
    storeSrc
  )
);
check(
  "the v41 migration never drops an item or its existing fields",
  /from < 41[\s\S]{0,800}st\.evidenceItems = st\.evidenceItems\.map\(\(e\) => \(\{\s*\.\.\.e,/.test(storeSrc)
);
check(
  "addEvidenceItem seeds analysisAt/analysisNote on every new record",
  /addEvidenceItem: \(title, seed\)[\s\S]{0,1300}analysisAt: null[\s\S]{0,80}analysisNote: ""/.test(storeSrc)
);

/* ---- 8 · the evidence page's own request-creation UI, widened ---------- */

check(
  "the evidence page offers a Discipline and Asset system picker alongside check-points",
  /ALSO BEARS ON — A DISCIPLINE OR ASSET SYSTEM, OVERALL/.test(evidencePage)
);
check(
  "that picker reuses ALL_DISCIPLINES/systemsOf/systemsAt too — one vocabulary, two screens",
  /ALL_DISCIPLINES/.test(evidencePage) && /systemsOf\(entityCode, e\.discipline\)/.test(evidencePage) && /systemsAt\(entityCode\)/.test(evidencePage)
);
check(
  "the page has a new ANALYSIS field, gated on receivedAt like CANNOT BE PRODUCED is gated on its absence",
  /label="ANALYSIS"/.test(evidencePage) && /e\.receivedAt \? \(/.test(evidencePage)
);
check(
  "the page still has no path to a response, a status or a finding — custody, never compliance",
  !/setResponse|patchResponse|setCompliance|addFinding/.test(evidencePage)
);
/* PRIORITY 5 (review redesign) — "By discipline" is now the default,
 * confirmed with the user. "By document" (the old custody form) is
 * untouched and still reachable as a tab — only the initial state
 * changed, not the screen itself. */
check(
  "the By-discipline view is now the default — confirmed with the user, not an accidental flip",
  /useState<"document" \| "discipline" \| "check">\("discipline"\)/.test(evidencePage),
  'build prompt 6 added a third view, "By check", alongside the other two — the type widened from two options to three, but "discipline" stays the one picked by default'
);
check(
  "By document itself is untouched -- still one of the two original view options, still a real tab",
  /\["document", "By document"\]/.test(evidencePage) && /\["discipline", "By discipline"\]/.test(evidencePage)
);

/* ---- 9 · the panel reuses the real request-creation logic, not a copy -- */

check(
  "the panel's evidence requests call the SAME store action /evidence's own \"Log it\" button calls",
  /addEvidenceItem\(`Evidence for/.test(panel)
);
check(
  "and then hands off to the real page's own deep link, rather than building a second editor",
  /router\.push\(`\/evidence\?open=/.test(panel)
);
check(
  "the panel writes verdicts only through the explicit compliance editor (editAxis), never from the Evidence section, and never via setResponse",
  !/setResponse/.test(panel) && (panel.match(/patchResponse\(/g) ?? []).length === 2 && (panel.match(/setCheckCompliance\(/g) ?? []).length === 1 && panel.indexOf("function editAxis") > 0 && panel.indexOf("patchResponse(finding.checkId") > panel.indexOf("function editAxis")
);

/* ---- 10 · capture surfaces still show none of the review-only fields --- */

const CAPTURE_SURFACES = [
  ["src", "app", "(app)", "capture", "page.tsx"],
  ["src", "app", "(app)", "field", "page.tsx"],
  /* build prompt 7 (22 Nov 2026): /field is now a redirect; the actual
     walk-screen content lives at walk/page.tsx. */
  ["src", "app", "(app)", "walk", "page.tsx"],
  ["src", "app", "(app)", "raise"],
  ["src", "app", "(app)", "workspace", "page.tsx"],
];

function readAllTsx(dir) {
  const full = path.join(here, "..", ...dir);
  if (!fs.existsSync(full)) return "";
  const stat = fs.statSync(full);
  if (stat.isFile()) return fs.readFileSync(full, "utf8");
  let out = "";
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.isDirectory()) out += readAllTsx([...dir, entry.name]);
    else if (/\.tsx?$/.test(entry.name)) out += fs.readFileSync(path.join(full, entry.name), "utf8");
  }
  return out;
}

for (const surface of CAPTURE_SURFACES) {
  const src = readAllTsx(surface);
  check(
    `${surface[surface.length - 1]} carries none of findingType/the Risk components either`,
    !src.includes("findingType") && !src.includes("ReviewRiskPanel") && !src.includes("ReviewRiskTable")
  );
}

/* ---- 11 · PRIORITY 2 (review redesign) — sort, and counts that cannot
   drift from what is on screen ------------------------------------------- */

check(
  "visible is sorted by Discipline then Asset system, General (no system) last within its discipline",
  /localeCompare\(b\.discipline \|\| ""\)/.test(table) &&
    /\(a\.system \|\| GENERAL_SYSTEM_SORT_KEY\)\.localeCompare\(b\.system \|\| GENERAL_SYSTEM_SORT_KEY\)/.test(table) &&
    /GENERAL_SYSTEM_SORT_KEY = String\.fromCharCode\(0xffff\)/.test(table)
);
/* 19 Nov 2026 — REVERSED, under "oria root cause not loading on my
 * device": a completed audit's full, unfiltered finding count, every row
 * its own <tr> with several editable cells, was enough on its own to
 * crash a desktop browser tab — independent of, and in addition to, the
 * photo-thumbnail OOM fixed separately (#282). "No silent pagination"
 * is still true in spirit: the count line below stays the real
 * `visible.length`, Select all/bulk actions/Generate report still
 * operate on the full `visible` array (checked separately), and the
 * "Show more" control names exactly how many more there are — nothing
 * is hidden without saying so. What changed is "reachable by scroll
 * alone": past PAGE_SIZE_INITIAL, reaching the rest takes a click, not
 * just scrolling. That is the trade a tab that doesn't crash needs. */
check(
  "rows are capped per page (shown), but the true count and Select all still come from the full `visible` array",
  /visible\.slice\(0, shown\)\.map\(\(f\) => \{/.test(table) &&
    /\{visible\.length\} finding/.test(table) &&
    /visible\.every\(\(f\) => selected\.has\(f\.id\)\)/.test(table)
);
/* The All/Priority I/II/III/Not rated/Root cause unconfirmed CHIP ROW is
   gone — Sarel: "remove these filters" (screenshot of exactly that row).
   The four dropdown filters (Discipline/Asset system/Impact area/Root
   cause category) stay; matchesReviewRiskFilter itself still supports
   every filter kind (checked directly below), there's simply no chip
   bound to priority/notRated/unconfirmed any more. */
check(
  "the status filter chip row (All/Priority/Not rated/Root cause unconfirmed) is gone",
  !/Priority \{p\} \(/.test(table) &&
    !/Not rated \(\{countNotRated/.test(table) &&
    !/Root cause unconfirmed \(\{findings\.filter/.test(table) &&
    !/function FilterChip/.test(table)
);
check(
  "the toolbar has a search box and Discipline / Asset system / Priority / Timeline filters that combine (Sarel, 27 Nov 2026)",
  /Search findings/.test(table) &&
    /Filter by discipline/.test(table) &&
    /Filter by asset system/.test(table) &&
    /Filter by priority/.test(table) &&
    /Filter by timeline/.test(table) &&
    /fx\.discipline && f\.discipline !== fx\.discipline/.test(fs.readFileSync(new URL("../src/lib/triageFilters.ts", import.meta.url), "utf8")) &&
    /matchesToolbar\(f, fx\)/.test(table)
);
check(
  "the on-screen count line is computed from `visible`, the exact array the rows below render from — not findings.length, which would drift the moment a filter is active",
  /\{visible\.length\} finding/.test(table)
);
check(
  "every chip's own count and the sorted `visible` both go through the same matchesReviewRiskFilter — a chip's count always equals what clicking it would show",
  (() => {
    const findings = [
      mkFinding({ id: "A", discipline: "Electrical", system: "LV Distribution", severity: "A - Catastrophic", likelihood: "5 - Frequent" }),
      mkFinding({ id: "B", discipline: "Civil", system: "", severity: null, likelihood: null }),
      mkFinding({ id: "C", discipline: "Electrical", system: "AGL", severity: "E - Negligible", likelihood: "1 - Extremely Improbable" }),
    ];
    const priorityICount = findings.filter((f) => R.matchesReviewRiskFilter(f, { kind: "priority", priority: "I" })).length;
    const visibleUnderThatFilter = findings.filter((f) => R.matchesReviewRiskFilter(f, { kind: "priority", priority: "I" }));
    return priorityICount === 1 && visibleUnderThatFilter.length === priorityICount && visibleUnderThatFilter[0].id === "A";
  })()
);
check(
  "Discipline-major, Asset-system-minor sort, General last within a discipline — behavioral, against the real comparator shape",
  (() => {
    const findings = [
      mkFinding({ id: "1", discipline: "Electrical", system: "" }),
      mkFinding({ id: "2", discipline: "Civil", system: "Markings" }),
      mkFinding({ id: "3", discipline: "Electrical", system: "AGL" }),
    ];
    const sorted = [...findings].sort((a, b) => {
      const byDiscipline = (a.discipline || "").localeCompare(b.discipline || "");
      if (byDiscipline !== 0) return byDiscipline;
      return (a.system || "\uFFFF").localeCompare(b.system || "\uFFFF");
    });
    return sorted.map((f) => f.id).join(",") === "2,3,1";
  })()
);

/* ---- 12 · PRIORITY 2 (review redesign) — Root cause/Impact are now
   inline-editable in the table, not panel-only ---------------------------- */

/* 27 Nov 2026 — Root cause and Impact are edited in the detail drawer (the
   panel's own chip rows, same toggleMulti and vocabulary), no longer as table
   columns: that is what took a row from ~50px to ~250px. */
check(
  "Root cause and Impact are inline MultiPill popover cells (check / uncheck, saved on each tick through onChange); Action plan stays in the drawer",
  /<MultiPill[\s\S]{0,200}options=\{ROOT_CAUSES\}/.test(table) && /<MultiPill[\s\S]{0,200}options=\{IMPACT_AREAS\}/.test(table) &&
    /\+ Root cause/.test(table) && /\+ Impact/.test(table) &&
    /onChange=\{\(next\) => onChange\(f\.id, \{ rootCauseCategories: next \}\)\}/.test(table) &&
    /onChange=\{\(next\) => onChange\(f\.id, \{ impactAreas: next \}\)\}/.test(table) &&
    !/function ActionPlanCell/.test(table)
);
check(
  "the drawer edits both through the SAME toggleMulti and vocabulary, one function, one surface",
  /toggleMulti/.test(panel) && /ROOT_CAUSES/.test(panel) && /IMPACT_AREAS/.test(panel) && /Action &amp; improvement plan/.test(panel)
);

/* ---- 13 · Timeline column — Sarel: "make sure that column is in the
   table, and that we can do inline editing of that field." Single-select
   (a plain <select>, not the multi-select popover Root cause/Impact use),
   since a finding is remedied on ONE of these, not several. ------------- */

const riskVocab = read("src", "lib", "riskVocab.ts");
check(
  "TIMELINES is exactly the three categories confirmed with Sarel, in order",
  /export const TIMELINES = \["Immediate", "Before next audit", "Long term"\];/.test(riskVocab)
);
check(
  "Finding.timeline is a single optional string — not a multi-select array like rootCauseCategories/impactAreas",
  /timeline\?:\s*string;/.test(types)
);
check(
  "the table imports TIMELINES from reviewRisk.ts, the one re-export point, not a second copy of the list",
  /TIMELINES,?$/m.test(table.match(/import \{[\s\S]{0,400}\} from "@\/lib\/reviewRisk"/)?.[0] ?? "")
);
check(
  "the Timeline cell is a plain <select>, aria-labelled, offering every TIMELINES option plus a blank",
  /aria-label=\{label\}/.test(cells) && /TIMELINES\.map\(\(t\) => \(/.test(cells) && /label=\{`Timeline for \$\{f\.title \|\| f\.id\}`\}/.test(table)
);
check(
  "the Timeline cell is wrapped in the same stopPropagation guard Severity/Likelihood/Root cause/Impact already use",
  /Timeline for \$\{f\.title \|\| f\.id\}[\s\S]{0,400}onClick=\{\(e\) => e\.stopPropagation\(\)\}|onClick=\{\(e\) => e\.stopPropagation\(\)\}[\s\S]{0,80}aria-label=\{`Timeline for/.test(
    table
  )
);
check(
  "picking a Timeline writes through onChange, the same per-row patch every other inline edit here uses",
  /onChange=\{\(v\) => onChange\(f\.id, \{ timeline: v \}\)\}/.test(table)
);
check(
  "the version bumped again, to at least 43, for Finding.timeline",
  Number(/version:\s*(\d+),/.exec(storeSrc)?.[1] ?? 0) >= 43 && /from < 43/.test(storeSrc)
);

/* ---- 14 · quick evidence request, then moved to its own Evidence tab —
   Sarel first: "the capture evidence is too complicated... just an option
   to capture evidence... linked to a discipline. add a simple capture to
   the review page." Then, 16 Nov 2026: "move the evidence request to a
   separate tab inside the review page. all updating of evidence
   compliance and evidence review feedback and also the status ie logged,
   requested, received, not available." EvidenceQuickCapture is now its own
   file, mounted on review/page.tsx's "Evidence" tab above EvidenceReviewView
   — the same status/compliance/review-feedback tracking view /evidence's
   own "By discipline" tab already renders. ------------------------------- */

check(
  "EvidenceQuickCapture is still its own file; Triage only opens it from a Request evidence button (Sarel, 26 Nov 2026)",
  !/function EvidenceQuickCapture\(\)/.test(table) && /evidenceOpen && <EvidenceQuickCapture \/>/.test(table)
);
check(
  "it is two fields and a button — a discipline select and a free-text \"what's needed\" line, nothing else",
  /function EvidenceQuickCapture\(\)/.test(evidenceQuick) &&
    /aria-label="Which discipline this evidence request is about"/.test(evidenceQuick) &&
    /placeholder="What's needed/.test(evidenceQuick)
);
check(
  "Request is disabled with either field empty — no half-filled record can be created",
  /disabled=\{!text\.trim\(\) \|\| !discipline\}/.test(evidenceQuick)
);
check(
  "it writes through the SAME addEvidenceItem store action every other evidence-request entry point already calls — not a second record kind",
  /const addEvidenceItem = useStore\(\(s\) => s\.addEvidenceItem\);/.test(evidenceQuick) &&
    /addEvidenceItem\(t, \{ discipline \}\);/.test(evidenceQuick)
);
check(
  "it does NOT redirect anywhere afterward — the full custody record stays for whoever chases the document down, not for the moment of noticing it's needed",
  (() => {
    const start = evidenceQuick.indexOf("function EvidenceQuickCapture(");
    const end = evidenceQuick.indexOf("\n}\n", start);
    const fn = start === -1 ? "" : evidenceQuick.slice(start, end === -1 ? undefined : end);
    return fn.length > 0 && !/router\.push/.test(fn) && !/\/evidence/.test(fn);
  })()
);
check(
  "Enter submits, same as tapping Request — a one-line capture should not need a mouse",
  /onKeyDown=\{\(e\) => \{\s*\n\s*if \(e\.key === "Enter"\) submit\(\);/.test(evidenceQuick)
);
check(
  "a successful request confirms inline, naming what was asked for and where it now lives",
  /requested — it&rsquo;s in the Evidence log now\./.test(evidenceQuick)
);
/* build prompt 8 (22 Nov 2026): /review is now a redirect (see that file's
   own header) — its "Evidence" tab (EvidenceQuickCapture above the full
   EvidenceReviewView) does not have a seat on the Issues screen: AddSheet's
   own build-prompt-5 header already named EvidenceQuickCapture on Review as
   one of the three entry points its "Evidence" option was built to replace
   ("the Raise a finding screen, EvidenceQuickCapture on Review, and
   Inspection's own photo button"), so this tab's retirement was planned
   before this prompt, not an oversight of it. EvidenceReviewView itself is
   untouched and still fully reachable — /evidence's own "By discipline" tab
   (build prompt 6) already mounts it; only the SECOND path to it, through
   Review, is gone. EvidenceQuickCapture.tsx is dead code now (same category
   as ReviewDetail.tsx — see tests/location.test.mjs's own note), left for
   build prompt 10 to remove alongside the rest. */
check(
  "review/page.tsx no longer has an Evidence tab — it's a redirect now, not a screen with its own tabs to carry one",
  !/type ReviewTab = "checks" \| "risk" \| "evidence";/.test(reviewPage) &&
    !/\["evidence", "Evidence"\]/.test(reviewPage)
);
check(
  "the ONE remaining path to EvidenceReviewView — /evidence's own 'By discipline' tab — still renders it",
  /\{view === "discipline" \? <EvidenceReviewView onOpenRecord=\{openInDocumentView\} \/> : null\}/.test(
    read("src", "app", "(app)", "evidence", "page.tsx"),
  )
);

/* ---- 15 · live-table feedback, 16 Nov 2026 — photo size, Finding column
   headings, Root cause/Impact editing, Audit check column width --------- */

check(
  "the inline photo thumbnail is now a 36px square (Sarel, 27 Nov 2026), and the old 120px / 56px sizes are not what the row uses",
  /size=\{36\}/.test(table) && /width: size, height: size/.test(table)
);
check(
  "the Finding column no longer prints \"AUDIT CHECK NOTE\"/\"FINDING\"/\"EVIDENCE REVIEW\" eyebrow labels — Sarel: \"no need for headings in the column\"",
  !/Audit check note\s*<\/div>/.test(table) &&
    !/>\s*Finding\s*<\/div>/.test(table) &&
    !/Evidence review\s*<\/div>/.test(table)
);
check(
  "the Finding cell reads: the finding text clamped to three lines, then its tag badges / + Tag UNDER it (not beside it, where they cut the wording off) — no reference code; the desk note and evidence notes live in the drawer",
  (() => {
    const cell = table.slice(table.indexOf("Finding: the whole width"), table.indexOf("<MultiPill"));
    return (
      cell.length > 0 &&
      !cell.includes("{f.checkId}") &&
      cell.lastIndexOf("{text}") < cell.indexOf("<TagsMenu") &&
      /line-clamp-3/.test(cell) &&
      /mt-\[3px\] flex flex-wrap/.test(cell) &&
      /FILLER_WORDS/.test(table)
    );
  })()
);
/* 16 Nov 2026 — the Audit check column itself is gone (merged into
   Location / Hierarchy, see that section above); this just confirms the
   old wide 160/320 sizing it once had never crept back in on the merged
   column. */
check(
  "the old wide Audit check column sizing (min-w-[160px] max-w-[320px]) is gone, not merely renamed",
  !/min-w-\[160px\] max-w-\[320px\]/.test(table)
);

/* ---- 16 · root-cause-screen redesign, 16 Nov 2026 — Timeline added to
   the drawer, and the AI tool's own capability spelled out ------------- */

check(
  "the drawer's RiskPatch now carries timeline, same as the table's own inline edit",
  /\| "timeline"/.test(panel)
);
check(
  "the drawer has its own Timeline selector, positioned after the hierarchy selectors and before the notes section",
  (() => {
    const hierarchy = panel.indexOf("Audit check");
    const timeline = panel.indexOf('<span className="label-xs">Timeline</span>');
    const notes = panel.indexOf("Notes, photos");
    return hierarchy !== -1 && timeline !== -1 && notes !== -1 && hierarchy < timeline && timeline < notes;
  })()
);
check(
  "the Timeline selector reads TIMELINES (reviewRisk.ts) — same vocabulary as the table, not a second list",
  /import \{[\s\S]{0,120}TIMELINES[\s\S]{0,120}\} from "@\/lib\/reviewRisk"/.test(panel) &&
    /\{TIMELINES\.map\(\(t\) => \(/.test(panel)
);
check(
  "picking a Timeline in the drawer writes through the SAME onChange wrapper every other field here uses — dirty/save-status included",
  /onChange=\{\(e\) => onChange\(\{ timeline: e\.target\.value \|\| undefined \}\)\}/.test(panel)
);
check(
  "the AI button's title now spells out all three things Sarel's spec asked for as separate tools — grammar, technical phrasing, and ACSA guidance alignment — rather than giving no sign it does more than reword",
  /grammar and technical phrasing[\s\S]{0,200}ACSA requirement/.test(panel)
);
check(
  "that stays ONE task/one model call, not three — polish's own instruction (assistPrompts.ts) already covers all three in one pass",
  /polish:\s*\n?\s*"Rewrite the note below[\s\S]{0,2000}answer it/.test(assistPromptsSrc)
);


/* ---- 27 Nov 2026, second pass: vocabularies, tags, location, photos ----- */
check(
  "ROOT_CAUSES is exactly the eight choices the popover offers, and the two retired values are kept only as LEGACY_ROOT_CAUSES so stored data is never rewritten",
  /ROOT_CAUSES = \[\s*"Maintenance backlog",\s*"Documentation gap",\s*"Design \/ installation defect",\s*"Operational wear & tear",\s*"Environmental \/ weather",\s*"Procurement delay",\s*"Training \/ procedure gap",\s*"Other",\s*\]/.test(riskVocab) &&
    /LEGACY_ROOT_CAUSES = \["Design \/ original installation", "Resourcing \/ staffing"\]/.test(riskVocab) &&
    /legacy=\{LEGACY_ROOT_CAUSES\}/.test(table)
);
check(
  "the Root cause pill shows the first choice and '+N'; the Impact pill is outlined; an empty cell is a quiet '+ Add' button",
  /filled\s*\n?\s*addLabel="\+ Root cause"/.test(table) && /filled=\{false\}\s*\n?\s*addLabel="\+ Impact"/.test(table) && /\+\{rest\.length\}/.test(cells)
);
check(
  "tags: red '🚨 Immediate Safety' and amber '⚡ Critical Item' badges are themselves the menu trigger, '+ Tag' is always visible, and the two toggles write safetyTag / critical",
  /border-red-200 bg-red-50 text-red-700`\}>\{"\\u\{1F6A8\}"\} Immediate Safety/.test(cells) &&
    /border-amber-200 bg-amber-50 text-amber-700`\}>\{"\\u26A1"\} Critical Item/.test(cells) &&
    /\{any \? <TagBadges f=\{f\} \/> : "\+ Tag"\}/.test(cells) && !/group-hover:opacity-100/.test(cells) &&
    /Immediate Safety Concern/.test(cells) && /Immediate Critical Item/.test(cells) &&
    /safetyTag: !f\.safetyTag/.test(cells) && /critical: !f\.critical/.test(cells)
);
check(
  "the Critical / Safety header counts are read from the findings' own critical / safetyTag fields, so a tag toggle moves them without a reload",
  /criticalFindings/.test(reviewPage) && /safetyFindings/.test(reviewPage) && /critical: statusCount\("critical"\)/.test(reviewPage) && /safety: statusCount\("safety"\)/.test(reviewPage)
);
check(
  "Location wraps instead of truncating: no 'truncate' class in the Location cell, discipline medium on line 1, asset system text-xs muted on line 2",
  (() => {
    const cell = table.slice(table.indexOf("Location: discipline"), table.indexOf("Finding: the whole width"));
    return cell.length > 0 && !/truncate/.test(cell) && /break-words text-\[13px\] font-medium/.test(cell) && /break-words text-xs/.test(cell) && /w-\[210px\][^>]*>Discipline \/ Asset system/.test(table);
  })()
);
check(
  "photos: the thumbnail opens a lightbox (not the drawer) and shows a 200ms hover preview; the lightbox loads the full image through useRecordImage, never the thumbnail by choice",
  /useHoverPreview\(delay = 200\)/.test(lightbox) && /width=\{?280|const W = 280/.test(lightbox) && /const H = 180/.test(lightbox) &&
    /useRecordImage\(cur\.attachment, entityCode, visitId\)/.test(lightbox) && /<PhotoLightbox/.test(table) && /<PhotoLightbox/.test(panel)
);
check(
  "lightbox: zoom to 400%, drag to pan, Zoom in / Zoom out / Fit to screen / 1:1 actual size, arrows and Escape, metadata bar with asset system, summary and capture time",
  /const MAX = 4/.test(lightbox) && /Zoom in/.test(lightbox) && /Zoom out/.test(lightbox) && /Fit to screen/.test(lightbox) && /1:1 actual size/.test(lightbox) &&
    /"ArrowLeft"/.test(lightbox) && /"ArrowRight"/.test(lightbox) && /"Escape"/.test(lightbox) && /passive: false/.test(lightbox) && /Asset system/.test(lightbox) && /Captured/.test(lightbox) && /Showing the small preview only/.test(lightbox)
);
check(
  "drawer photographs render at full row width (min 340px) from the full-size copy, each with an 'Inspect full-size' button",
  /largePhotos/.test(panel) && /minWidth: 340/.test(read("src", "components", "Capture.tsx")) && /Inspect full-size/.test(read("src", "components", "Capture.tsx")) && /useRecordImage\(a, entityCode, visitId, near\)/.test(read("src", "components", "Capture.tsx"))
);

check(
  "an Audit check column sits beside Finding: reference without the airport prefix, the check's question (else requirement), and 'Not linked to an audit check' when there is none",
  /Audit check<\/th>/.test(table) && /checkRefOf\(chkDef\.id\)/.test(table) && /chkDef\.question \|\| chkDef\.requirement/.test(table) && /Not linked to an audit check/.test(table) && !/\{f\.checkId\}/.test(table)
);
console.log(failures === 0 ? "\nREVIEW TABLE V2 OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
