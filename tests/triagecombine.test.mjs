/* TRIAGE — ONE ROW PER AUDIT CHECK (Sarel, 30 Nov 2026): notes about one
 * check from the audit check, the evidence review and the walkabout are one
 * row; a general item with no audit check never merges. Pure planner is run;
 * store and screen are pinned.
 * Run: node --import ./tests/alias.mjs tests/triagecombine.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { planCombine, planPullIn, rowCompliance, stageNotesFor, stageOfFinding } from "../src/lib/triageCombine.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

const F = (id, checkId, title, o = {}) => ({
  id, checkId, entity: "FAOR", discipline: "Electrical", system: "AGL", area: "", title, description: title,
  createdAt: Number(id.replace(/\D/g, "")) || 1, attachments: [], ...o,
});
const R = (o = {}) => ({
  compliance: null, fieldCompliance: null, siteInspection: null, evidenceStatus: null, evidenceVerdict: null,
  observation: "", fieldObservation: "", evidenceStatusNote: "", evidencePendingNote: "", evidenceProves: "", ...o,
});
const E = (id, o = {}) => ({ id, title: "DoEL register", checkIds: ["C1"], insufficientAt: null, insufficientReason: "", unavailableAt: null, unavailableReason: "", ...o });
const info = () => ({ discipline: "Electrical", system: "AGL" });
const plan = (o) => planCombine({ findings: [], responses: {}, evidence: [], checkInfo: info, ...o });

/* ---- several findings on one check become one row ---- */
const two = plan({ findings: [F("F-1", "C1", "Cracked gland"), F("F-2", "C1", "No label on DB-3")] });
check("two findings on one audit check become a single plan", two.length === 1 && two[0].keep === "F-1" && two[0].absorb.join() === "F-2");
check("the merged description carries both notes", /Cracked gland/.test(two[0].description) && /No label on DB-3/.test(two[0].description));
check("a lone finding on a check is left alone", plan({ findings: [F("F-1", "C1", "Cracked gland")] }).length === 0);

/* ---- a general item for an asset system never falls in ---- */
const gen = plan({ findings: [F("F-1", null, "General: no spares list"), F("F-2", null, "General: no spares policy"), F("F-3", "C1", "Cracked gland")] });
check("findings with no audit check are never merged, even in the same system", gen.length === 0);
const mixed = plan({ findings: [F("F-1", null, "General item"), F("F-2", "C1", "A"), F("F-3", "C1", "B")] });
check("a general item beside a merging check is not absorbed", mixed.length === 1 && !mixed[0].absorb.includes("F-1") && mixed[0].keep !== "F-1");
check("different checks are different rows", plan({ findings: [F("F-1", "C1", "A"), F("F-2", "C2", "B")] }).length === 0);

/* ---- the three stages ---- */
const resp = { C1: R({ compliance: "NC", observation: "Interview: no DoEL register on site", fieldCompliance: "NC", fieldObservation: "Walk: DB-3 door missing", evidenceStatus: "specificNotAvailable", evidenceStatusNote: "Calibration certificates not produced" }) };
const all = plan({ findings: [F("F-1", "C1", "Cracked gland")], responses: resp });
check("audit-check, walkabout and evidence notes fold into the check's one finding", all.length === 1 && all[0].keep === "F-1" && all[0].add.length === 3);
check("each carries its stage label", /Audit check: .*no DoEL register/.test(all[0].description) && /Walkabout: .*DB-3 door missing/.test(all[0].description) && /Evidence review: .*Calibration certificates/.test(all[0].description));
check("the row lists all three stages", all[0].stages.join() === "check,evidence,walk");
check("a check with notes but no finding gets one new row carrying them", (() => {
  const p = plan({ responses: resp });
  return p.length === 1 && p[0].keep === null && p[0].add.length === 3 && p[0].system === "AGL";
})());
check("a compliant check's note is context, not an issue: no row", plan({ responses: { C1: R({ compliance: "C", observation: "MOC in place and includes hira review" }) } }).length === 0);
check("a walkabout note only counts when the walk or site inspection found a problem", stageNotesFor(R({ fieldCompliance: "C", fieldObservation: "all fine" }), []).length === 0);
check("an evidence item declared insufficient or unavailable adds its reason", (() => {
  const n = stageNotesFor(undefined, [E("D1", { insufficientAt: 5, insufficientReason: "wrong revision" }), E("D2", { title: "Logbook", unavailableAt: 6, unavailableReason: "not kept" }), E("D3")]);
  return n.length === 2 && n.every((x) => x.stage === "evidence") && /wrong revision/.test(n[0].text);
})());
check("a Requires-evidence finding is the evidence review's; walk-tagged photos make it the walkabout's; otherwise the audit check's", stageOfFinding(F("F-1", "C1", "x", { findingType: "needs-evidence" })) === "evidence" &&
  stageOfFinding(F("F-2", "C1", "x", { attachments: [{ id: "a", kind: "photo", channel: "walk" }] })) === "walk" && stageOfFinding(F("F-3", "C1", "x")) === "check");

/* ---- idempotent: applying the plan and planning again changes nothing ---- */
(() => {
  const p = plan({ findings: [F("F-1", "C1", "Cracked gland"), F("F-2", "C1", "No label")], responses: resp })[0];
  const merged = F("F-1", "C1", "Cracked gland", { description: p.description, stages: p.stages, combinedNoteKeys: p.keys });
  check("planning again after a combine finds nothing to do", plan({ findings: [merged], responses: resp }).length === 0);
  const again = plan({ findings: [merged], responses: { C1: R({ ...resp.C1, fieldObservation: "Walk: DB-3 door missing AND pole leaning" }) } });
  check("a note edited later is added once, without repeating the old lines", again.length === 1 && again[0].add.length === 1 && again[0].add[0].stage === "walk");
  const deleted = F("F-1", "C1", "Cracked gland", { description: "Cracked gland", stages: ["check"], combinedNoteKeys: p.keys });
  check("a note an auditor deleted from the text is not put back", plan({ findings: [deleted], responses: resp }).length === 0);
})();
check("a check the auditor un-combined (skip list) is left alone", plan({ findings: [F("F-1", "C1", "A"), F("F-2", "C1", "B")], skip: new Set(["C1"]) }).length === 0);
check("deleted findings are ignored", plan({ findings: [F("F-1", "C1", "A"), F("F-2", "C1", "B", { deletedAt: 9 })] }).length === 0);

/* ---- wiring ---- */
const page = src("app/(app)/issues/page.tsx");
const store = src("lib/store.ts");
check("triage plans the combine on open from findings, responses and evidence items", /planCombine\(\{[\s\S]*findings,[\s\S]*responses,[\s\S]*evidence: evidenceItemsAll/.test(page));
check("the banner says what was combined and offers Undo, and an undone check stays separate", /data-testid="combined-banner"/.test(page) && /undoCombineNow/.test(page) && /squawk-combine-separate/.test(page));
check("the store merges through the existing reversible mergeFindings, and can undo", /combineByCheck: \(plans\)/.test(store) && /mergeInto\(work, p\.keep, p\.absorb, patch/.test(store) && /undoCombine: \(undo\)/.test(store));

const table = src("components/ReviewRiskTable.tsx");
check("a combined (or Compliant) row shows every labelled note (not just the lead title) and a badge per stage", /combinedRow \? f\.description/.test(table) && /data-testid="stage-badge"/.test(table) && /STAGE_LABEL\[st\]/.test(table));


/* ---- COMPLIANT: pull in every internal note and the notes on checks that are fine ---- */
const pull = (o) => planPullIn({ compliant: [], responses: {}, checkInfo: info, ...o });
check("every check's internal note is pulled in as one Compliant row", (() => {
  const p = pull({ responses: { C1: R({ internalNote: "Ask Thabile for the 2024 register" }), C2: R() } });
  return p.length === 1 && p[0].checkId === "C1" && p[0].keep === null && /Internal note: Ask Thabile/.test(p[0].description);
})());
check("an internal note is pulled in even when the check is non-compliant (it is never an issue)", pull({ responses: { C1: R({ compliance: "NC", internalNote: "chase" }) } }).length === 1);
check("notes on a check that is fine are pulled in with their stage; a problem note is left to the issue row", (() => {
  const p = pull({ responses: { C1: R({ compliance: "C", observation: "MOC in place", fieldObservation: "Walk fine", internalNote: "x" }), C2: R({ compliance: "NC", observation: "Missing" }) } });
  return p.length === 1 && p[0].checkId === "C1" && /Audit check: MOC in place/.test(p[0].description) && /Walkabout: Walk fine/.test(p[0].description);
})());
check("pulling in twice adds nothing; a new note extends the same row", (() => {
  const first = pull({ responses: { C1: R({ internalNote: "one" }) } })[0];
  const row = F("F-9", "C1", first.title, { findingType: "compliant", internalOnly: true, description: first.description, combinedNoteKeys: first.keys });
  const again = pull({ compliant: [row], responses: { C1: R({ internalNote: "one" }) } });
  const more = pull({ compliant: [row], responses: { C1: R({ internalNote: "one", observation: "two" }) } });
  return again.length === 0 && more.length === 1 && more[0].keep === "F-9" && /one/.test(more[0].description) && /Audit check: two/.test(more[0].description);
})());

/* ---- EVERY AUDIT CHECK GETS A ROW (30 Nov 2026) ---- */
const CHK = (id) => ({ id, discipline: "Electrical", system: "S", label: `${id} — requirement` });
const allChecks = (responses, compliant = []) => planPullIn({ compliant, responses, checkInfo: info, checks: ["C1", "C2", "C3", "C4", "C5"].map(CHK) });
check("with the check list given, EVERY check gets a row, whatever was recorded; a Non-compliance check is shown by its issue row if it has one, otherwise it gets its own row", (() => {
  const base = { C2: R({ compliance: "C" }), C3: R({ compliance: "NC" }), C4: R({ compliance: "N/A" }) };
  const withIssue = planPullIn({ compliant: [], responses: base, checkInfo: info, checks: ["C1", "C2", "C3", "C4", "C5"].map(CHK), hasIssue: (id) => id === "C3" });
  const noIssue = allChecks(base);
  return withIssue.length === 4 && !withIssue.some((x) => x.checkId === "C3") && noIssue.length === 5 && noIssue.find((x) => x.checkId === "C3").state === "nc" && rowCompliance({ findingType: "compliant", checkState: "nc" }) === "non-compliant" && withIssue.find((x) => x.checkId === "C1").state === "none" && /C1/.test(withIssue.find((x) => x.checkId === "C1").title);
})());
check("only an internal note captured → tagged Internal note, and compliance is NOT set (planPullIn never touches the response)", (() => {
  const resp = R({ internalNote: "Chase the register" });
  const p = allChecks({ C1: resp }).find((x) => x.checkId === "C1");
  return p.state === "internal" && /Internal note: Chase/.test(p.description) && resp.compliance === null;
})());
check("discussed with no issues (Compliant) → shows as compliant with the relevant notes", (() => {
  const p = allChecks({ C1: R({ compliance: "C", observation: "MOC in place", fieldObservation: "Walk fine" }) }).find((x) => x.checkId === "C1");
  return p.state === "discussed" && /Audit check: MOC in place/.test(p.description) && /Walkabout: Walk fine/.test(p.description);
})());
check("a second pass adds nothing until a check's state or notes change", (() => {
  const first = allChecks({ C1: R({ compliance: "C", observation: "ok" }) });
  const rows = first.map((x, i) => F(`F-${i}`, x.checkId, x.title, { findingType: "compliant", internalOnly: true, description: x.description, combinedNoteKeys: x.keys, checkState: x.state }));
  const again = allChecks({ C1: R({ compliance: "C", observation: "ok" }) }, rows);
  const changed = allChecks({ C1: R({ compliance: "C", observation: "ok" }), C2: R({ internalNote: "new" }) }, rows);
  return again.length === 0 && changed.length === 1 && changed[0].checkId === "C2" ? true : again.length === 0 && changed.some((x) => x.checkId === "C2");
})());
const pg = src("app/(app)/issues/page.tsx");
check("Triage hands planPullIn the whole check list, and the table tags each row (Discussed / Internal note / Not applicable / Nothing recorded)", /checks: checkRows\(\)/.test(pg) && /CHECK_STATE_LABEL\[f\.checkState\]/.test(src("components/ReviewRiskTable.tsx")) && /discussed: "Discussed – no issues"/.test(src("lib/triageCombine.ts")));

check("pulling in audit-check rows is ONE store write for the whole pass (319 writes made Triage slow and crash), and never creates a second row for a check that already has one", (() => {
  const body = store.slice(store.indexOf("pullInNotes: (plans) => {"), store.indexOf("undoCombine: (undo) => {"));
  return (body.match(/(?<![.\w])set\(/g) ?? []).length === 1 && !/get\(\)\.addFinding|get\(\)\.updateFinding/.test(body) && /existing\.get\(p\.checkId\)/.test(body) && /freshCompliant\(\)/.test(page);
})());
check("a walkabout Non-compliant (or any problem verdict) with NO issue row still reaches triage: state, and its note, come in on the audit-check row", (() => {
  const p = planPullIn({ compliant: [], responses: { C1: R({ fieldCompliance: "NC", fieldObservation: "Corroded busbar" }), C2: R({ fieldCompliance: "NV", fieldObservation: "Could not open panel" }), C3: R({ compliance: "NV" }) }, checkInfo: info, checks: ["C1", "C2", "C3"].map(CHK), hasIssue: () => false });
  const by = (id) => p.find((x) => x.checkId === id);
  return by("C1").state === "nc" && /Walkabout: Corroded busbar/.test(by("C1").description) && by("C2").state === "evidence" && /Could not open/.test(by("C2").description) && by("C3").state === "evidence" && rowCompliance({ findingType: "compliant", checkState: "evidence" }) === "evidence";
})());
check("…but when an issue row already carries a problem note, it is not repeated on the audit-check row", (() => {
  const p = planPullIn({ compliant: [], responses: { C1: R({ compliance: "NC", observation: "Missing", fieldCompliance: "NC", fieldObservation: "Seen" }) }, checkInfo: info, checks: ["C1"].map(CHK), hasIssue: () => true });
  return p.length === 0;
})());
check("Deleted does not list the originals triage folded into a combined row (they are only soft-deleted so the merge can be undone)", /f\.deletedAt && !f\.mergedInto/.test(store));
check("the Triage search also matches the audit check code, so typing ELE-006 finds the row whatever its text says", /\$\{f\.checkId \?\? ""\} \$\{f\.title\}/.test(src("lib/triageFilters.ts")));
const types = src("lib/types.ts");
const rr = src("lib/reviewRisk.ts");
const cells = src("components/TriageCells.tsx");
check("Compliant is a fourth Type: in the finding type, the label map, the type menu and the panel", /"needs-evidence" \| "compliant"/.test(types) && /compliant: "Compliant"/.test(rr) && /"needs-evidence", "compliant"\] as const/.test(cells) && /"needs-evidence", "compliant"\] as const/.test(src("components/ReviewRiskPanel.tsx")));
check("choosing Compliant sticks (Sarel, 7 Dec 2026: could not set a row to compliant): it counts as compliant and pulling in notes never turns it back", /next\.checkState = "discussed"/.test(store) && /next\.typeLocked = true/.test(store) && /typeLocked === true/.test(store) && /!keep\.typeLocked\)\)/.test(src("lib/triageCombine.ts")) && /typeLocked\?: boolean/.test(types));
check("choosing Compliant makes the note internal; leaving it puts it back in the reports", /p\.findingType === "compliant"\) \{\s*next\.internalOnly = true/.test(store) && /f\.findingType === "compliant" && p\.internalOnly === undefined\) next\.internalOnly = false/.test(store));
check("every findings hook except useCompliantFindings leaves Compliant rows out, so counts, reports, sync and carry-forward never see them", (store.match(/f\.findingType !== "compliant"/g) ?? []).length >= 2 && /export function useCompliantFindings/.test(store));
check("Triage has a Compliant filter chip with its own list, and Pull in notes there; the CSV export is off for it", /compliant: "Compliant"/.test(page) && /f === "compliant" \? compliantFindings/.test(page.replace(/\n\s*/g, " ")) && /data-testid="pull-in-notes"/.test(page) && /\|\| issuesFilters\.includes\("compliant"\)/.test(page));
check("Triage filters are multi-select: chips toggle, none selected = All, Carried/Deleted stand alone", /const \[issuesFilters, setIssuesFilters\]/.test(page) && /toggleIssuesFilter/.test(page) && /role="checkbox"/.test(page) && /f === "carried" \|\| f === "deleted"\) return cur\.includes\(f\) \? \[\] : \[f\]/.test(page));
check("a Compliance filter offers every option, multi-select, and matches on the ROW (its own Type), not the check's desk verdict — so Compliant never shows Non-compliance rows", /rowCompliance\(f\)/.test(page) && /data-testid="compliance-filter"/.test(page) && /complianceFilters\.includes\(rowCompliance\(f\)\)/.test(page) && !/responses\[f\.checkId\]\?\.compliance/.test(page) && /ROW_COMPLIANCE_LABEL\)/.test(page));
check("rowCompliance reads the row: Non-compliance, Observation and Requires evidence by Type; Compliant rows by their check state (Discussed → Compliant, N/A, otherwise Not set)", rowCompliance({ findingType: "non-compliance" }) === "non-compliant" && rowCompliance({ findingType: "observation" }) === "observation" && rowCompliance({ findingType: "needs-evidence" }) === "evidence" && rowCompliance({ findingType: "compliant", checkState: "discussed" }) === "compliant" && rowCompliance({ findingType: "compliant", checkState: "na" }) === "na" && rowCompliance({ findingType: "compliant", checkState: "internal" }) === "notset" && rowCompliance({ findingType: "compliant" }) === "notset");
check("Triage creates a row for every audit check as soon as it opens (no chip or button needed), and the All view lists them with the open issues", /\}, \[entityCode, responses, compliantFindings\]\);/.test(page) && !/autoPulled/.test(page) && /const allShown = useMemo\(\(\) => \[\.\.\.allOpenFindings, \.\.\.compliantFindings\]/.test(page) && /all: statusCount\("all"\)/.test(page));
check("pulled-in rows are created compliant + internal (except a Non-compliance check, below), and the report drops internalOnly rows", /findingType: p\.asNc \? "non-compliance" : "compliant",\s*internalOnly: !p\.asNc/.test(store) && /filter\(\(f\) => !f\.internalOnly\)/.test(src("components/ReviewRiskReport.tsx")));
const ncPlan = planPullIn({ compliant: [], responses: { C1: R({ compliance: "NC", observation: "Cracked" }), C2: R({ compliance: "C" }) }, checkInfo: info, checks: ["C1", "C2"].map(CHK), hasIssue: () => false });
check("a Non-compliance check with no issue raised is planned as a real non-compliance row (asNc), a compliant one is not", ncPlan.find((x) => x.checkId === "C1")?.asNc === true && ncPlan.find((x) => x.checkId === "C2")?.asNc === false);
const oldRow = { id: "F-OLD", checkId: "C1", findingType: "compliant", internalOnly: true, checkState: "nc", combinedNoteKeys: [], description: "" };
const migr = planPullIn({ compliant: [oldRow], responses: { C1: R({ compliance: "NC", observation: "Cracked" }) }, checkInfo: info, checks: ["C1"].map(CHK), hasIssue: () => false });
check("an older internal Compliant row for a Non-compliance check is converted once, then left alone (ncMigrated), so an auditor who sets it back to Compliant is not overridden", migr[0]?.asNc === true && planPullIn({ compliant: [{ ...oldRow, ncMigrated: true }], responses: { C1: R({ compliance: "NC", observation: "Cracked" }) }, checkInfo: info, checks: ["C1"].map(CHK), hasIssue: () => false }).every((x) => !x.asNc));
{
  const rs = { C1: R({ compliance: "NC", observation: "Cracked", internalNote: "ask site" }) };
  const withIssue = planPullIn({ compliant: [], responses: rs, checkInfo: info, checks: ["C1"].map(CHK), hasIssue: () => true });
  check("a Non-compliance check that ALREADY has an issue row is never planned as another Non-compliance row (that loop made 2,483 copies on ORTIA)", withIssue.every((x) => !x.asNc));
  const settled = planPullIn({ compliant: [{ id: "F-INT", checkId: "C1", findingType: "compliant", internalOnly: true, checkState: "nc", combinedNoteKeys: withIssue[0]?.keys ?? [], description: "" }], responses: rs, checkInfo: info, checks: ["C1"].map(CHK), hasIssue: () => true });
  check("once its internal row exists the plan is empty, so the pass settles in one go", withIssue.length === 1 && settled.length === 0);
  check("the store also refuses to stack a second Non-compliance row for a check that has one", /hasIssueRow\.has\(p\.checkId\)\) continue/.test(store));
}
check("applying the plan makes the row non-compliance, not internal, and records the migration", /findingType: "non-compliance" as const, internalOnly: false, ncMigrated: true/.test(store));
check("combineByCheck lands every new row and plain update in ONE set() (75 sets re-serialised a 7 MB store and ran Triage out of memory)", (() => { const m = store.match(/combineByCheck: \(plans\) => \{[\s\S]*?return undo;\s*\},/); return !!m && (m[0].match(/(?<![.\w])set\(/g) ?? []).length === 1 && !/addFinding\(/.test(m[0]); })());
check("the device write keeps one write in flight and only the latest value waiting", /pendingWrite\.set\(name, value\)[\s\S]{0,400}while \(pendingWrite\.has\(name\)\)/.test(store));
check("a Triage pass applies its merges on a local copy, not one store write per merge (364 full-store writes froze O.R. Tambo for 40 s)", (() => { const m = store.match(/combineByCheck: \(plans\) => \{[\s\S]*?return undo;\s*\},/); return !!m && !/mergeFindings\(/.test(m[0]) && /mergeInto\(work, p\.keep/.test(m[0]); })());

check("the Type pill shows what the chips and the Compliance filter count the row as: a Compliant note whose audit check is Non-compliant reads Non-compliant, not a green Compliant (Sarel, 4 Dec 2026)", /counted=\{rowCompliance\(f\)\}/.test(table) && /counted !== OWN_COUNT\[type\]/.test(cells) && /short: ROW_COMPLIANCE_LABEL\[counted!\]/.test(cells) && rowCompliance({ findingType: "compliant", checkState: "nc" }) === "non-compliant" && rowCompliance({ findingType: "compliant", checkState: "discussed" }) === "compliant");
check("the pill's menu still edits the row's real type, and a pill that differs says why on hover", /aria-checked=\{t === type\}/.test(cells) && /Counted as \$\{s\.short\} because its audit check is marked that way/.test(cells) && /onChange=\{\(t\) => onChange\(f\.id, \{ findingType: t \}\)\}/.test(table));

console.log(failures === 0 ? "\nTRIAGE COMBINE OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
