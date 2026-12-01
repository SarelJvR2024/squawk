/* STANDARD EVIDENCE PICKER (Sarel, 1 Dec 2026): a generic, ACSA/ICAO-based menu of
 * evidence per discipline on the Evidence page; tick what applies, confirm, and one
 * request per ticked item is written for the current airport.
 * Run: node --import ./tests/alias.mjs tests/standard-evidence.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond) => { if (cond) console.log(`PASS  ${name}`); else { failures++; console.log(`FAIL  ${name}`); } };

const mod = await import("../src/lib/standardEvidence.ts");
const { STANDARD_EVIDENCE, groupsFor, alreadyRequested, planStandardRequests, learnedEvidence, learnedFor, COMMON } = mod;
const checks = JSON.parse(fs.readFileSync(path.join(here, "..", "src", "data", "checks.json"), "utf8"));
const registerDisciplines = [...new Set(checks.map((c) => c.discipline))].sort();
const named = STANDARD_EVIDENCE.filter((g) => g.discipline !== COMMON).map((g) => g.discipline).sort();

check("every register discipline has its own standard list", JSON.stringify(named) === JSON.stringify(registerDisciplines));
check("a common list for every discipline exists", STANDARD_EVIDENCE.some((g) => g.discipline === COMMON && g.items.length > 0));
const all = STANDARD_EVIDENCE.flatMap((g) => g.items);
check("every item has a title and a basis (ACSA code or ICAO document)", all.every((x) => x.title.length > 10 && /ACSA|ICAO|SANS/.test(x.basis)));
check("item ids are unique", new Set(all.map((x) => x.id)).size === all.length);
const acsaCodes = new Set(checks.flatMap((c) => (c.acsaDocs ?? []).map((a) => a.doc.replace(/\s+/g, " "))));
const cited = all.flatMap((x) => x.basis.match(/[A-Z]\d{3}(?: ?\d{3}[A-Z]{1,2}| ?[A-Z]{3,4}|P)\b/g) ?? []);
const unknown = [...new Set(cited.map((c) => c.replace(/\s+/g, " ")))].filter((c) => ![...acsaCodes].some((a) => a.replace(/ /g, "") === c.replace(/ /g, "")));
check(`every ACSA code cited exists in the register's own document list (unknown: ${unknown.join(", ") || "none"})`, unknown.length === 0);
check("a discipline shows the common list first, then its own", groupsFor("Civil").map((g) => g.discipline).join("|") === `${COMMON}|Civil`);
check("an unknown discipline falls back to the common list only", groupsFor("Nope").length === 1);

const civ = groupsFor("Civil")[1].items;
check("already-requested is matched on title, case-insensitively", alreadyRequested(civ[0], [civ[0].title.toUpperCase()]) && !alreadyRequested(civ[0], ["something else"]));
const plan = planStandardRequests([civ[0], civ[0], civ[1]], "Civil", [civ[1].title]);
check("ticking an item twice, or one already logged, writes it once or not at all", plan.length === 1 && plan[0].title === civ[0].title);
check("a discipline item is filed under that discipline, with its basis in the notes", plan[0].seed.discipline === "Civil" && /Basis: /.test(plan[0].seed.notes));
const common = STANDARD_EVIDENCE[0].items[0];
check("a common item is not scoped to one discipline", planStandardRequests([common], "Civil", [])[0].seed.discipline === undefined);

const sheetShell = src("components", "StandardEvidenceSheet.tsx");
const sheet = src("components", "StandardEvidencePicker.tsx");
const view = src("components", "EvidenceReviewView.tsx");
const page = src("app", "(app)", "evidence", "page.tsx");

check("nothing is written until the auditor confirms", /const confirm = \(\)/.test(sheet) && /onClick=\{confirm\}/.test(sheet) && !/useEffect\([^)]*add\(/s.test(sheet));
check("requests go through addEvidenceItem for the current airport", /s\.addEvidenceItem/.test(sheet) && /add\(p\.title, p\.seed\)/.test(sheet));
check("the Evidence page has a Standard list button that opens the sheet", /data-testid="open-standard-evidence"/.test(page) && /<StandardEvidenceSheet/.test(page));

/* ---- the list builds itself ---- */
const ev = (title, entity, o = {}) => ({ title, entity, requestedAt: 1000, createdAt: 1000, discipline: undefined, checkIds: [], ...o });
const disc = (id) => (id === "KSIA-CIV-001" ? "Civil" : undefined);
const log = [
  ev("Runway rubber removal contractor reports", "FAOR", { discipline: "Civil" }),
  ev("  runway rubber removal   contractor REPORTS ", "FALE", { discipline: "Civil", requestedAt: 5000 }),
  ev("Apron lighting lux survey", "FAOR", { checkIds: ["KSIA-CIV-001"] }),
  ev("Board pack for the quarter", "FAOR"),
  ev(civ[0].title.toUpperCase(), "FAOR", { discipline: "Civil" }),
  ev("abc", "FAOR"),
];
const L = learnedEvidence(log, disc);
check("a request not in the built-in list becomes a learned option", L.some((x) => x.title === "Apron lighting lux survey"));
check("the same request at two airports is one option, counted twice, with the latest date", (() => { const r = L.find((x) => /rubber removal/i.test(x.title)); return r && r.times === 2 && r.sites.length === 2 && r.lastAt === 5000; })());
check("a built-in item that was requested is not learned a second time", !L.some((x) => x.title.toLowerCase() === civ[0].title.toLowerCase()));
check("its discipline comes from the request, or from the check it was raised on", L.find((x) => /lux survey/.test(x.title)).scope === "Civil" && L.find((x) => /rubber/.test(x.title)).scope === "Civil");
check("a request with no discipline is offered under every discipline", L.find((x) => /Board pack/.test(x.title)).scope === null && learnedFor(L, "Electrical").some((x) => /Board pack/.test(x.title)) && !learnedFor(L, "Electrical").some((x) => /lux survey/.test(x.title)));
check("junk shorter than six characters is never offered", !L.some((x) => x.title === "abc"));
check("the most-requested learned option comes first", L[0].times === 2);
const lp = planStandardRequests([L.find((x) => /Board pack/.test(x.title)), L.find((x) => /lux survey/.test(x.title))], "Civil", []);
check("a learned option keeps its own discipline when requested", lp[0].seed.discipline === undefined && lp[1].seed.discipline === "Civil");
check("the picker is built from every request, but 'already requested' is per airport and per audit", /learnedEvidence\(allItems/.test(sheet) && /e\.entity === entityCode && e\.originVisit === visit/.test(sheet) && /data-testid="std-evidence-learned"/.test(sheet));
/* ---- the picker is also inline on the Evidence page ---- */
check("the sheet and the Evidence view share one picker component", /<StandardEvidencePicker/.test(sheetShell) && /<StandardEvidencePicker/.test(view));
check("the inline panel opens by itself while nothing is requested, then stays where the auditor puts it", /stdPanel \?\? items\.length === 0/.test(view) && /data-testid="standard-panel"/.test(view));
check("the inline picker starts on the page's discipline filter", /initialDiscipline=\{disciplineFilter === "all" \? undefined : disciplineFilter\}/.test(view));
check("the page header has one toggle for the inline list and keeps + Add request", /data-testid="toggle-standard-panel"/.test(view) && /\+ Add request/.test(view));
const pick = src("components", "StandardEvidencePicker.tsx");
check("a learned option can be hidden and shown again, device-locally, without deleting any request", /std-evidence-hide-/.test(pick) && /squawk-hidden-learned-evidence/.test(pick) && /std-evidence-show-hidden/.test(pick));
const storeSrc = src("lib", "store.ts");
check("a failed save only sets persistError when it changes, so a full device cannot loop on retries", /persistError !== why\) useStore\.setState/.test(storeSrc));
const edm = STANDARD_EVIDENCE.find((g) => g.discipline === "Energy & Demand Management").items;
check("Energy & Demand lists the eight Energy and Metering Controls requests (calibration, bill reconciliation, abnormal consumption, sub-metering, planned and running projects, lighting management and controls)", ["latest calibration done on electricity meters", "utility bills are reconciled", "abnormal consumption", "sub-metering", "planned projects for energy-saving", "lighting management system", "lighting-control systems", "projects in execution"].every((k) => edm.some((x) => x.title.includes(k))));
const ele = STANDARD_EVIDENCE.find((g) => g.discipline === "Electrical").items;
check("Electrical carries Mike's reworded requests (AGL certificates, MV breaker tests, ATS switchover, lightning protection, barriers and ORHVS) and no duplicate wording", ["AGL as-built circuit", "contact resistance", "ATS test", "lightning protection", "authorised-persons register"].every((k) => ele.some((x) => x.title.includes(k))) && new Set(ele.map((x) => x.title)).size === ele.length);
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nSTANDARD EVIDENCE OK");
