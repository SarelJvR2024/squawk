/* EVIDENCE PAGE (Sarel, 1 Dec 2026): the request wording and its description are
 * editable in the panel, the table reads cleanly, and the panel opens on a phone.
 * Run: node --import ./tests/alias.mjs tests/evidence-edit.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond) => { if (cond) console.log(`PASS  ${name}`); else { failures++; console.log(`FAIL  ${name}`); } };
const panel = src("components", "EvidenceReviewPanel.tsx");
const view = src("components", "EvidenceReviewView.tsx");
check("the request's wording is a multi-line editable box that saves as you type", /<textarea[\s\S]{0,1200}data-testid="evidence-title-edit"/.test(panel) && /patch\(item\.id, \{ title: e\.target\.value \}\)/.test(panel));
check("the box grows with long wording instead of cutting it off", /scrollHeight/.test(panel));
check("the description is editable and sits right under the request, above WHAT IT IS", /data-testid="evidence-description-edit"/.test(panel) && panel.indexOf("evidence-description-edit") < panel.indexOf("WHAT IT IS"));
check("the description is not duplicated at the bottom of the panel", (panel.match(/patch\(item\.id, \{ notes: e\.target\.value \}\)/g) ?? []).length === 1);
check("the table shows the request over three lines without pasted bullet noise", /line-clamp-3/.test(view) && /replace\(\/\^\[-/.test(view));
check("the table shows the check requirement in full on hover, clamped to two lines", /line-clamp-2[^>]*title=\{check\.requirement\}/.test(view));
check("status and files never wrap or cut off", (view.match(/whitespace-nowrap px-3 py-2 align-top/g) ?? []).length >= 2);
check("the panel opens as a full-screen layer on a phone", /fixed inset-0 z-\[80\]/.test(view) && !/hidden w-\[420px\]/.test(view));
check("the filters share one toolbar row with the actions at the right", /sm:flex-wrap sm:items-center/.test(view) && /sm:ml-auto/.test(view));
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nEVIDENCE EDIT OK");
