/* THE SUITE TABLE IN tests/README.md, CHECKED AGAINST THE SUITES.
 *
 * That table claims an assertion count per suite and a total, and the total is
 * quoted in every pull request description as evidence of how much is covered.
 * It was verified by hand when it was written. By 2026-09-10 eight of its rows
 * had gone stale and one suite was missing from it entirely — every one of them
 * drifting upward, so the table was understating the cover while reading as
 * though somebody had checked.
 *
 * A hand-verified number is verified once. This runs the source suites and
 * reads back the PASS lines they print, which is what "assertions run" means
 * everywhere else in this repo.
 *
 * SOURCE SUITES ONLY. The browser suites need a server, a build and a browser;
 * starting all thirteen to count their PASS lines would take minutes and would
 * fail for reasons that have nothing to do with the table. Their rows stay
 * hand-verified, and this file says so rather than pretending otherwise.
 *
 * It also does not run ITSELF — a suite that runs every suite including itself
 * does not terminate.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const readme = fs.readFileSync(path.join(here, "README.md"), "utf8");

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

/* The three that import the app's real modules need the alias loader. Kept as
   one list rather than a try/catch, so a new suite that needs it fails loudly
   here instead of being silently counted as zero. */
const NEEDS_ALIAS = new Set([
  "reporttext.test.mjs",
  "checkresults.test.mjs",
  "reportpolish.test.mjs",
  "exportall.test.mjs",
  "reportmodel.test.mjs",
  "triage.test.mjs",
  "dedupe.test.mjs",
  "photolibrary.test.mjs",
  "triagecombine.test.mjs",
  "sharepoint.test.mjs",
  "merge.test.mjs",
  "figures.test.mjs",
  "attendance.test.mjs",
  "attendanceregister.test.mjs",
  "isf.test.mjs",
  "toolbox.test.mjs",
  "incident.test.mjs",
  "sync-coverage.test.mjs",
  "import-pack.test.mjs",
  "ortia-v3-pack.test.mjs",
  "hazardpromotion.test.mjs",
  "carryforward.test.mjs",
  "librarescreen.test.mjs",
  "auditdates.test.mjs",
  "relinkphoto.test.mjs",
  "exports.test.mjs",
  "graph.test.mjs",
  "progress-restore.test.mjs",
  "compliancefinding.test.mjs",
  "summary-discipline-coverage.test.mjs",
  "review-risk-fields.test.mjs",
  "review-table-v2.test.mjs",
  "evidence-review.test.mjs",
  "reviewsavestate.test.mjs",
  "channel-counts.test.mjs",
  "checkresult.test.mjs",
  "evidenceimport.test.mjs",
  "triagefilters.test.mjs",
  "byteselsewhere.test.mjs",
  "refnumbers.test.mjs",
]);
/* graph.test.mjs ALSO needs --experimental-transform-types: GraphError's
   constructor uses TS parameter properties, which Node's type-stripping
   alone cannot erase (actual code generation, not just a type to drop) — see
   run-all.sh's own copy of this same note. */
const NEEDS_TRANSFORM_TYPES = new Set(["graph.test.mjs"]);
const SELF = "suite-table.test.mjs";

/* Every source suite needs a ROW, this file included — a suite that exempts
   itself from the table is the first one to go missing from it. Only the
   RUNNING is skipped for itself, because a suite that runs every suite
   including itself does not terminate. */
const suites = fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort();
const runnable = suites.filter((f) => f !== SELF);

/* ---- 1 · every source suite has a row ----------------------------------- */

const rowOf = (file) => {
  const m = readme.match(
    new RegExp(`\\| \`${file.replace(/\./g, "\\.")}\` \\| ([^|]+) \\| (\\d+) \\|`)
  );
  return m ? { server: m[1].trim(), count: Number(m[2]) } : null;
};

const unlisted = suites.filter((f) => !rowOf(f));
check(
  "every source suite appears in the table",
  unlisted.length === 0,
  unlisted.join(", ") || ""
);

/* ---- 2 · and its number is the number it actually prints ---------------- */

const stale = [];
for (const file of runnable) {
  const row = rowOf(file);
  if (!row) continue;
  const args = [
    ...(NEEDS_TRANSFORM_TYPES.has(file) ? ["--experimental-transform-types"] : []),
    ...(NEEDS_ALIAS.has(file) ? ["--import", "./tests/alias.mjs"] : []),
    `tests/${file}`,
  ];
  let out;
  try {
    out = execFileSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  } catch (e) {
    /* A red suite is somebody else's failure to report, not this one's — but
       its output is still countable, so the table is still checked. */
    out = `${e.stdout ?? ""}`;
  }
  const actual = (out.match(/^PASS /gm) ?? []).length;
  if (actual !== row.count) stale.push(`${file}: table says ${row.count}, suite prints ${actual}`);
}

check(
  "and every row's assertion count is what the suite prints today",
  stale.length === 0,
  stale.join("\n        ")
);

/* ---- 3 · the total is the sum of the rows -------------------------------- */

/* Including the browser rows, which this file does not run — their numbers are
   taken from the table on trust, so the TOTAL is still checked even though the
   rows behind half of it are hand-verified. */
/* Two things this regex learned the hard way. [a-z0-9.-] and not [a-z], because
   a11y.js and e2e.js carry digits; and [^|]+ for the server column, because
   ai.js answers it "yes, two of them". A pattern that quietly skips four rows
   makes the total it is checking meaningless, and it fails silently — the sum
   just comes out lower and matches nothing. */
const rows = [...readme.matchAll(/\| `[a-z0-9.-]+\.(?:test\.mjs|js)` \| [^|]+ \| (\d+) \|/g)];
const sum = rows.reduce((n, m) => n + Number(m[1]), 0);
const claimed = Number((readme.match(/\*\*([\d,]+) assertions in total\*\*/) ?? [])[1]?.replace(/,/g, ""));

check(
  "the table has rows for every suite it counts",
  rows.length >= suites.length,
  `${rows.length} rows for ${suites.length} source suites plus the browser ones`
);

check(
  "the stated total is the sum of the rows",
  sum === claimed,
  `rows add to ${sum}, the prose says ${claimed}`
);

/* ---- 4 · and the suite count in the opening line ------------------------- */

const WORDS = {
  thirty: 30, "thirty-one": 31, "thirty-two": 32, "thirty-three": 33,
  "thirty-four": 34, "thirty-five": 35, "thirty-six": 36, "thirty-seven": 37,
  "thirty-eight": 38, "thirty-nine": 39, forty: 40, "forty-one": 41, "forty-two": 42,
  "forty-three": 43, "forty-four": 44, "forty-five": 45,
  "forty-six": 46, "forty-seven": 47, "forty-eight": 48, "forty-nine": 49, "fifty": 50,
  "fifty-one": 51, "fifty-two": 52, "fifty-three": 53, "fifty-four": 54, "fifty-five": 55,
  "fifty-six": 56, "fifty-seven": 57, "fifty-eight": 58, "fifty-nine": 59, sixty: 60, "sixty-one": 61,
  "sixty-two": 62, "sixty-three": 63, "sixty-four": 64, "sixty-five": 65, "sixty-six": 66,
  "sixty-seven": 67, "sixty-eight": 68, "sixty-nine": 69, seventy: 70, "seventy-one": 71, "seventy-two": 72,
  "seventy-three": 73, "seventy-four": 74, "seventy-five": 75, "seventy-six": 76, "seventy-seven": 77,
  "seventy-eight": 78, "seventy-nine": 79, eighty: 80, "eighty-one": 81,
  "eighty-two": 82, "eighty-three": 83, "eighty-four": 84, "eighty-five": 85,
  "eighty-six": 86, "eighty-seven": 87, "eighty-eight": 88, "eighty-nine": 89, ninety: 90,
  "ninety-one": 91, "ninety-two": 92, "ninety-three": 93, "ninety-four": 94,
  "ninety-five": 95, "ninety-six": 96, "ninety-seven": 97, "ninety-eight": 98, "ninety-nine": 99,
  hundred: 100,
  /* review-risk-fields.test.mjs's own row pushed the table past 100 rows.
     English does not hyphenate "a hundred and one" as one word; this file's
     opening-line regex requires one (`\S+`), so this is the one entry in
     this table that is a convention for THIS FILE rather than standard
     English — same trade tablet.test.mjs's own arbitrary-value breakpoints
     make for a nav bar's one callsite. */
  "hundred-and-one": 101,
  "hundred-and-two": 102,
  "hundred-and-three": 103,
  "hundred-and-four": 104,
  "hundred-and-five": 105,
  "hundred-and-six": 106,
  "hundred-and-seven": 107,
  "hundred-and-eight": 108,
  "hundred-and-nine": 109,
  "hundred-and-ten": 110,
  "hundred-and-eleven": 111,
  "hundred-and-twelve": 112,
  "hundred-and-thirteen": 113,
  "hundred-and-fourteen": 114,
  "hundred-and-fifteen": 115,
  "hundred-and-sixteen": 116,
  "hundred-and-seventeen": 117,
  "hundred-and-eighteen": 118,
  "hundred-and-nineteen": 119,
  "hundred-and-twenty": 120,
  "hundred-and-twenty-one": 121,
  "hundred-and-twenty-two": 122,
  "hundred-and-twenty-three": 123,
  "hundred-and-twenty-three": 123,
  "hundred-and-twenty-four": 124,
  "hundred-and-twenty-five": 125,
  "hundred-and-twenty-six": 126,
  "hundred-and-twenty-seven": 127,
  "hundred-and-twenty-eight": 128,
  "hundred-and-twenty-nine": 129,
  "hundred-and-thirty": 130,
  "hundred-and-thirty-one": 131,
  "hundred-and-thirty-two": 132,
  "hundred-and-thirty-three": 133,
  "hundred-and-thirty-four": 134,
  "hundred-and-thirty-five": 135,
  "hundred-and-thirty-six": 136,
  "hundred-and-thirty-seven": 137,
  "hundred-and-thirty-eight": 138,
  "hundred-and-thirty-nine": 139,
  "hundred-and-forty": 140,
  "hundred-and-forty-one": 141,
  "hundred-and-forty-two": 142,
  "hundred-and-ten": 110,
  "thirty-seven": 37,
  "twenty-four": 24, "twenty-five": 25, "twenty-six": 26,
  "twenty-seven": 27, "twenty-eight": 28, "twenty-nine": 29,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
};
const opening = readme.match(/^(\S+) suites, no framework\. (\S+) need a running server; ([\w-]+) do not\./m);
check(
  "the opening line's suite counts are words for the right numbers",
  opening
    ? WORDS[opening[3].toLowerCase()] === suites.length &&
      WORDS[opening[1].toLowerCase()] === rows.length
    : false,
  opening
    ? `says ${opening[1]} suites and ${opening[3]} without a server; there are ${rows.length} rows and ${suites.length} source suites`
    : "the opening line does not match its own shape"
);

console.log(failures === 0 ? "\nSUITE TABLE OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
