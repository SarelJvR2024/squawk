/* ICAO MATRIX ON THE CHECK TAB + EDITABLE EVIDENCE (Sarel, 28 Nov 2026).
 * Data integrity of the matrix import and wiring pins.
 * Run: node tests/standardsmatrix.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (...p) => fs.readFileSync(path.join(here, "..", ...p), "utf8");
let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

const matrix = JSON.parse(read("src", "data", "icaoMatrix.json"));
const docs = JSON.parse(read("src", "data", "icaoDocs.json"));
const checks = JSON.parse(read("src", "data", "checks.json"));
const ids = new Set(docs.map((d) => d.id));

check("every one of the 324 checks has a matrix entry", checks.length === 324 && checks.every((c) => matrix[c.id]));
const rel = (e) => e.rel.split(":")[0].trim();
const counts = {};
for (const e of Object.values(matrix)) counts[rel(e)] = (counts[rel(e)] ?? 0) + 1;
check("the relevance split matches the 28 Nov matrix: Direct 75, Supporting 89, Guidance only 64, Management system 23, None 73", counts.Direct === 75 && counts.Supporting === 89 && counts["Guidance only"] === 64 && counts["Management system"] === 23 && Object.entries(counts).filter(([k]) => !["Direct", "Supporting", "Guidance only", "Management system"].includes(k)).reduce((n, [, v]) => n + v, 0) === 73, JSON.stringify(counts));
check("every Direct check carries its specifications, sections and a caution note", Object.values(matrix).filter((e) => rel(e) === "Direct").every((e) => e.specs.length > 0 && e.secs.length > 0 && e.caution));
check("every document link points at a file or folder in the ICAO library list", Object.values(matrix).every((e) => e.secs.every((s) => s.file === null || ids.has(s.file))));
check("Annex 14 clauses link to the Annex 14 Vol I file", Object.values(matrix).every((e) => e.secs.filter((s) => s.doc === "Annex 14 Vol I").every((s) => s.file === "1Q1eGpDrWizWt0hBOWh6p2_tFTr8cMVGl")));
check("at least 190 checks cite Annex 14 Vol I and every cited clause list is non-empty", Object.values(matrix).filter((e) => e.secs.some((s) => s.doc === "Annex 14 Vol I")).length >= 190 && Object.values(matrix).every((e) => e.secs.every((s) => s.refs.length > 0)));
check("the ICAO library list has no duplicate ids", ids.size === docs.length);
check("the 'measure or see on site' text is carried for checks that have it (61 ICAO measures plus ACSA values)", Object.values(matrix).filter((e) => e.measure).length >= 150);

const lib = read("src", "lib", "icaoMatrix.ts");
check("Drive view and download links are built from the file id, folders open as folders", /drive\.google\.com\/uc\?export=download&id=/.test(lib) && /drive\/folders\//.test(lib) && /drive\/file\/d\/\$\{d\.id\}\/view|file\/d\/\$\{d\.id\}\/view/.test(lib));
check("the copyright note says read-and-cite only", /read and cite the clause and edition; do not print, republish/.test(lib));
const sheet = read("src", "components", "CheckStandardsSheets.tsx");
check("the Standards sheet shows the matrix: relevance, sections with View and Download, specifications, measure on site and the caution", /data-testid="icao-matrix"/.test(sheet) && /What ICAO specifies/.test(sheet) && /Measure or see on site/.test(sheet) && />\s*Download\s*</.test(sheet) && /How far this was checked/.test(sheet));
check("the Standards sheet lists ACSA's procedures for the check with the clause and a link", /data-testid="acsa-docs"/.test(sheet) && /acsaFileFor\(d\.doc\)/.test(sheet));
check("the register's own ICAO citation is still shown beneath the matrix", /ICAO — as the register cites it/.test(sheet));
check("evidence requested on a check can be edited from the check tab", /updateEvidenceItem\(e\.id, \{ title: ev\.target\.value \}\)/.test(sheet));
const panel = read("src", "components", "EvidenceReviewPanel.tsx");
check("the evidence panel's title is an editable field that saves as you type", /data-testid="evidence-title-edit"/.test(panel) && /patch\(item\.id, \{ title: e\.target\.value \}\)/.test(panel));
check("document number, revision, date on the document and who it was asked of are editable in the panel", /patch\(item\.id, \{ documentNo:/.test(panel) && /patch\(item\.id, \{ revision:/.test(panel) && /patch\(item\.id, \{ documentDate:/.test(panel) && /patch\(item\.id, \{ requestedFrom:/.test(panel));
check("who handed it over is editable once it is received", /patch\(item\.id, \{ receivedFrom:/.test(panel) && /item\.receivedAt \?/.test(panel));

console.log(failures === 0 ? "\nSTANDARDS MATRIX OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
