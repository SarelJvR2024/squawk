/* PHONE LAYOUT (Sarel, 1 Dec 2026): Triage rows become cards on a phone, the filter and
 * status chips scroll in one row instead of filling the screen, and the Add sheet is
 * grouped with same-size tiles.
 * Run: node --import ./tests/alias.mjs tests/mobile-triage.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond) => { if (cond) console.log(`PASS  ${name}`); else { failures++; console.log(`FAIL  ${name}`); } };
const table = src("components", "ReviewRiskTable.tsx");
const page = src("app", "(app)", "issues", "page.tsx");
const add = src("components", "AddSheet.tsx");
check("below md a Triage row is a grid card; from md it is the table row again", /data-testid="triage-row"/.test(table) && /grid-cols-\[28px_minmax\(0,1fr\)_auto_auto\]/.test(table) && /md:table-row md:h-\[52px\]/.test(table));
check("the column headings are hidden on a phone, not removed", /<thead className="hidden md:table-header-group">/.test(table));
check("root cause, impact and timeline stay in the detail drawer on a phone (hidden under md)", (table.match(/hidden md:table-cell/g) ?? []).length === 3);
check("every cell is a block on a phone and a table cell from md", (table.match(/block px-0 py-0 md:table-cell/g) ?? []).length === 7);
check("status and compliance chips scroll in one row on a phone and wrap from md", /no-scrollbar flex w-full gap-\[5px\] overflow-x-auto md:w-auto md:flex-wrap/.test(page) && /data-testid="compliance-filter" className="no-scrollbar flex w-full/.test(page));
check("the page columns can shrink, so a wide child cannot push the page past the phone's edge", /relative flex min-h-0 min-w-0 flex-1/.test(page) && /flex min-h-0 min-w-0 flex-1 flex-col/.test(page));
check("search is full width and the four filters scroll in one row on a phone", /basis-full/.test(table) && /data-testid="triage-filters"/.test(table));
check("the Add sheet groups Capture, Log and Photo library, each tile one size", /id="add-capture"/.test(add) && /id="add-log"/.test(add) && /id="add-library"/.test(add) && /!h-\[84px\] !flex-none/.test(add));
const tri = src("components", "TriageSuggestions.tsx");
check("AI cleanup review steps one finding at a time, with Back, Next and a position", /data-testid="review-prev"/.test(tri) && /data-testid="review-next"/.test(tri) && /data-testid="review-position"/.test(tri) && /useState<"one" \| "all">\("one"\)/.test(tri));
check("Show all restores the stacked list, and one button closes the whole review", /data-testid="review-mode"/.test(tri) && /data-testid="review-close"/.test(tri) && /setProposals\(\{\}\)/.test(tri));
check("accepting a card moves on to the next one still waiting", /function advance\(\)/.test(tri) && /applyAll\(f\); advance\(\)/.test(tri));
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nMOBILE TRIAGE OK");
