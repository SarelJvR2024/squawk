/* THE DASHBOARD'S TWO BREAKDOWNS (Sarel, 5 Dec 2026): open findings by type
 * (non-compliance, requires evidence to verify, observation) and previous open
 * findings by status now (closed, partially closed, open, not verified). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { priorBreakdown } from "../src/lib/priorBreakdown.ts";

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const page = fs.readFileSync(path.join(here, "..", "src", "app", "(app)", "dashboard", "page.tsx"), "utf8");

const b = priorBreakdown(["Closed", "Closed", "Partially closed", "Open - repeat", "Not verified", null, undefined]);
check("previous findings are counted by status now", b.closed === 2 && b.partial === 1 && b.open === 1);
check("a finding nobody has looked at counts as not verified, so the four add up to the total", b.notVerified === 3 && b.closed + b.partial + b.open + b.notVerified === b.total && b.total === 7);
check("no previous findings gives zeros", JSON.stringify(priorBreakdown([])) === JSON.stringify({ total: 0, closed: 0, partial: 0, open: 0, notVerified: 0 }));
check("the dashboard splits open findings into non-compliances, requires evidence to verify and observations, from the same type the report uses", /data-testid="findings-by-type"/.test(page) && /findingTypeFor\(f\) === "non-compliance"/.test(page) && /findingTypeFor\(f\) === "needs-evidence"/.test(page) && /findingTypeFor\(f\) === "observation"/.test(page) && /breakdown\("Requires evidence to verify"/.test(page));
check("the dashboard shows previous open findings as closed, partially closed, open and not verified, over the same prior set as the other prior tiles", /data-testid="prior-by-outcome"/.test(page) && /priorBreakdown\(priorScope\.map/.test(page) && /breakdown\("Partially closed"/.test(page) && /breakdown\("Open \(repeat\)"/.test(page) && /breakdown\("Not verified"/.test(page));

console.log(failures === 0 ? "\nDASHBOARD SPLIT OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
