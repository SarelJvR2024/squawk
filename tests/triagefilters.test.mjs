/* THE TRIAGE CHIPS COUNT UNDER EVERY FILTER (Sarel, 4 Dec 2026: "the top filters
 * and counts are confusing, don't add up, and don't update when filters are
 * applied, i.e. per discipline"). Run: node --import ./tests/alias.mjs --experimental-transform-types tests/triagefilters.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMPTY_TOOLBAR, matchesToolbar } from "../src/lib/triageFilters.ts";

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
const F = (o) => ({ id: "x", title: "", description: "", discipline: "", system: "", ...o });
const rows = [F({ id: "1", discipline: "Civil", system: "Runway", checkId: "CIV-001" }), F({ id: "2", discipline: "Civil", system: "Apron" }), F({ id: "3", discipline: "Electrical", system: "AGL", checkId: "ELE-006", timeline: "immediate" })];
const n = (fx) => rows.filter((f) => matchesToolbar(f, { ...EMPTY_TOOLBAR, ...fx })).length;
check("no filter matches every row", n({}) === 3);
check("a discipline narrows the rows the chips count", n({ discipline: "Civil" }) === 2 && n({ discipline: "Electrical" }) === 1);
check("discipline, system and search combine", n({ discipline: "Civil", system: "Apron" }) === 1 && n({ q: "ele-006" }) === 1 && n({ discipline: "Civil", q: "ele-006" }) === 0);
check("timeline narrows too", n({ timeline: "immediate" }) === 1);

const page = src("app", "(app)", "issues", "page.tsx");
const table = src("components", "ReviewRiskTable.tsx");
check("the table and the chips use the SAME test, so a count cannot disagree with its list", /filtered = findings\.filter\(\(f\) => matchesToolbar\(f, fx\)\)/.test(table) && /matchesToolbar\(x, tb\)/.test(page) && /matchesToolbar\(f, tb\)/.test(page));
check("every status chip counts under the toolbar filters and the compliance chips", /const statusCount = \(f: IssuesFilter\)/.test(page) && /matchesToolbar\(x, tb\) && passesCompliance\(x\)/.test(page));
check("the compliance chips count under the status chips and add up to a shown total", /for \(const f of unionFindings\)/.test(page) && /data-testid="compliance-total"/.test(page) && /= \{complianceTotal\}/.test(page));
check("the filters start empty each time the table opens", /useEffect\(\(\) => resetToolbarFilters, \[\]\)/.test(table));

console.log(failures === 0 ? "\nTRIAGE FILTERS OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
