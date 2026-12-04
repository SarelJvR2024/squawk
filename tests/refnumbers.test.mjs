/* REPORT REFERENCE NUMBERS (src/lib/refNumbers.ts) — behavioural + wiring.
 * ORT-CIV-F-012: audit code, discipline code, kind letter, running number per
 * audit and discipline. The number is the identity; the letter follows the type. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditRefCode, disciplineRefCode, evidenceRef, findingRef, planIsEmpty, planRefNumbers, takesFindingNo } from "../src/lib/refNumbers.ts";

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => fs.readFileSync(path.join(here, "..", "src", p), "utf8");

const F = (id, o = {}) => ({ id, entity: "FAOR", discipline: "Civil", findingType: "non-compliance", createdAt: Number(id.slice(2)) * 10, ...o });
const E = (id, o = {}) => ({ id, entity: "FAOR", createdAt: Number(id.slice(2)) * 10, checkIds: [], discipline: "Civil", ...o });
const disc = (e) => e.discipline;
const apply = (list, plan, key) => list.map((x) => (plan[key][x.id] ? { ...x, refNo: plan[key][x.id] } : x));

/* ---- codes ---- */
check("audit codes follow the filing scheme, not the programme's short names", auditRefCode("FAOR") === "ORT" && auditRefCode("FAEL") === "KPA" && auditRefCode("FAPE") === "CDSIA" && auditRefCode("FALE") === "KSIA" && auditRefCode("FACT") === "CPT" && auditRefCode("HO") === "COR");
check("discipline codes come off the register's own check ids", disciplineRefCode("Civil") === "CIV" && disciplineRefCode("Electrical") === "ELE" && disciplineRefCode("Mechanical") === "MEC" && disciplineRefCode("Building & Facilities") === "BFM" && disciplineRefCode("Process Safety & Risk") === "PSR" && disciplineRefCode("Energy & Demand Management") === "EDM");
check("an unknown or empty discipline still gets a usable code", disciplineRefCode("") === "GEN" && disciplineRefCode("Unassigned") === "UNA" && disciplineRefCode("Hydraulics") === "HYD");

/* ---- format ---- */
check("a finding reads ORT-CIV-F-012, and the same record reads ORT-CIV-O-012 once it is an observation", findingRef({ entity: "FAOR", discipline: "Civil", findingType: "non-compliance", refNo: 12 }) === "ORT-CIV-F-012" && findingRef({ entity: "FAOR", discipline: "Civil", findingType: "observation", refNo: 12 }) === "ORT-CIV-O-012" && findingRef({ entity: "FAOR", discipline: "Civil", refNo: 12 }) === "ORT-CIV-F-012");
check("no number yet means no reference, never a made-up one", findingRef({ entity: "FAOR", discipline: "Civil" }) === "" && evidenceRef({ entity: "FAOR" }, "Civil") === "");
check("evidence reads ORT-CIV-E-004", evidenceRef({ entity: "FAOR", refNo: 4 }, "Civil") === "ORT-CIV-E-004");

/* ---- issuing ---- */
let fs1 = [F("F-3"), F("F-1"), F("F-2")];
let p = planRefNumbers(fs1, [], disc);
check("numbers go out in creation order, from 1", p.findings["F-1"] === 1 && p.findings["F-2"] === 2 && p.findings["F-3"] === 3);
fs1 = apply(fs1, p, "findings");
check("once issued the plan is empty, so the effect that applies it cannot loop", planIsEmpty(planRefNumbers(fs1, [], disc)));
const grown = [...fs1, F("F-9")];
check("a new finding takes the next number and never disturbs the issued ones", planRefNumbers(grown, [], disc).findings["F-9"] === 4 && Object.keys(planRefNumbers(grown, [], disc).findings).length === 1);
check("a deleted finding keeps its number reserved, so it is never reused", planRefNumbers([...fs1.map((f) => (f.id === "F-3" ? { ...f, deletedAt: 1 } : f)), F("F-9")], [], disc).findings["F-9"] === 4);
check("scopes are separate per audit and per discipline", (() => { const q = planRefNumbers([F("F-1"), F("F-2", { discipline: "Electrical" }), F("F-3", { entity: "FALE" })], [], disc).findings; return q["F-1"] === 1 && q["F-2"] === 1 && q["F-3"] === 1; })());

/* ---- who takes a number ---- */
check("compliant, internal, deleted and merged-away rows take none, so pull-in notes never burn numbers", !takesFindingNo(F("F-1", { findingType: "compliant" })) && !takesFindingNo(F("F-1", { internalOnly: true })) && !takesFindingNo(F("F-1", { deletedAt: 5 })) && !takesFindingNo(F("F-1", { mergedInto: "F-2" })) && takesFindingNo(F("F-1")) && takesFindingNo(F("F-1", { findingType: "observation" })));
const mixed = [F("F-1", { findingType: "compliant", internalOnly: true }), F("F-2"), F("F-3", { mergedInto: "F-2", deletedAt: 1 }), F("F-4")];
const pm = planRefNumbers(mixed, [], disc).findings;
check("only reportable rows are numbered, and without gaps", pm["F-1"] === undefined && pm["F-3"] === undefined && pm["F-2"] === 1 && pm["F-4"] === 2);
const flipped = apply(mixed, { findings: pm }, "findings").map((f) => (f.id === "F-1" ? { ...f, findingType: "non-compliance", internalOnly: false } : f));
check("a row that becomes reportable later takes the next free number, after those already issued", planRefNumbers(flipped, [], disc).findings["F-1"] === 3);
check("flipping a finding to an observation keeps its number", (() => { const a = apply([F("F-1")], planRefNumbers([F("F-1")], [], disc), "findings")[0]; const b = { ...a, findingType: "observation" }; return planIsEmpty(planRefNumbers([b], [], disc)) && findingRef(a).endsWith("-001") && findingRef(b).endsWith("-001") && findingRef(b).includes("-O-"); })());

/* ---- two devices hand out the same number ---- */
const clash = [F("F-1", { refNo: 5 }), F("F-2", { refNo: 5 }), F("F-3", { refNo: 2 })];
const pc = planRefNumbers(clash, [], disc).findings;
check("a clash is settled the same way everywhere: the earlier item keeps the number, the later one is re-issued the next free one", pc["F-1"] === undefined && pc["F-2"] === 6 && pc["F-3"] === undefined);
check("a clash settles in one pass", planIsEmpty(planRefNumbers(apply(clash, { findings: pc }, "findings"), [], disc)));
check("the outcome does not depend on the order the records arrive in", JSON.stringify(planRefNumbers([...clash].reverse(), [], disc)) === JSON.stringify(planRefNumbers(clash, [], disc)));

/* ---- evidence ---- */
const ev = [E("E-2"), E("E-1"), E("E-3", { discipline: "Electrical" })];
const pe = planRefNumbers([], ev, disc).evidence;
check("evidence is numbered in its own series per audit and discipline", pe["E-1"] === 1 && pe["E-2"] === 2 && pe["E-3"] === 1);
check("findings and evidence do not share a series", (() => { const q = planRefNumbers([F("F-1")], [E("E-1")], disc); return q.findings["F-1"] === 1 && q.evidence["E-1"] === 1; })());

/* ---- wiring ---- */
const store = src("lib/store.ts");
const report = src("components/ReviewRiskReport.tsx");
const page = src("app/report/page.tsx");
check("applying numbers never stamps updatedAt, so a number cannot win a merge against a colleague's newer edit", (() => { const m = /applyRefNumbers: \(plan\) =>[\s\S]*?\n\n/.exec(store); return !!m && !/updatedAt/.test(m[0]); })());
check("the shell and the report page both hand out numbers", /useRefNumbers\(\)/.test(src("components/AppShell.tsx")) && /useRefNumbers\(\)/.test(page));
check("every findings table in the report has a Ref column: the shared non-compliance and observation table, quick wins, the tagged lists and previous open findings; so does evidence", (report.match(/<th style=\{\{[^}]*\}\}>Ref<\/th>/g) ?? []).length >= 5 && (report.match(/<RefCell value=\{findingRef\(f\)\} \/>/g) ?? []).length >= 3 && /<RefCell value=\{evidenceRef\(e, evidenceDisciplineOf\(e\)\)\} \/>/.test(report) && /<RefCell value=\{r\.ref\} \/>/.test(report));
check("previous findings show the report ref when carried, and ACSA's own portal number when seeded", /o\.source === "carried" \? findingRef\(/.test(page) && /: o\.key,/.test(page));
check("the Triage table shows the same reference", /data-testid="finding-ref"/.test(src("components/ReviewRiskTable.tsx")) && /findingRef\(f\)/.test(src("components/ReviewRiskTable.tsx")));

console.log(failures === 0 ? "\nREF NUMBERS OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
