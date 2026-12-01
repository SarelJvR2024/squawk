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
const { STANDARD_EVIDENCE, groupsFor, alreadyRequested, planStandardRequests, COMMON } = mod;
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

const sheet = src("components", "StandardEvidenceSheet.tsx");
const page = src("app", "(app)", "evidence", "page.tsx");
check("nothing is written until the auditor confirms", /const confirm = \(\)/.test(sheet) && /onClick=\{confirm\}/.test(sheet) && !/useEffect\([^)]*add\(/s.test(sheet));
check("requests go through addEvidenceItem for the current airport", /s\.addEvidenceItem/.test(sheet) && /add\(p\.title, p\.seed\)/.test(sheet));
check("the Evidence page has a Standard list button that opens the sheet", /data-testid="open-standard-evidence"/.test(page) && /<StandardEvidenceSheet/.test(page));
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nSTANDARD EVIDENCE OK");
