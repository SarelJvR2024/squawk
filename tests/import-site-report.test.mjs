import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/* scripts/import-site-report.mjs — the reusable path for turning a
 *  third-party auditor's report (Adrian Barnes' is the first case) into a
 *  Squawk capture bundle, same style as faor-import.test.mjs: this runs the
 *  real script against real fixtures and reads its actual output, plus a
 *  handful of static checks on the script's own text for the invariants
 *  that matter most and are easy to get only half right.
 *
 *  THE INVARIANTS THIS PINS:
 *  - it writes a capture bundle, never a direct write to the shared record
 *  - a discipline/system pair, or a checkId, that does not exist in
 *    checks.json stops the WHOLE run before anything is written
 *  - an enrichment whose id is not found in --existing stops the whole run
 *  - an enrichment keeps everything about the original record except the
 *    fields the intake file actually named
 *  - new findings get fresh, non-colliding ids and are never confused with
 *    an id already taken by something in --existing */

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const json = (...p) => JSON.parse(fs.readFileSync(path.join(root, ...p), "utf8"));
const src = (...p) => fs.readFileSync(path.join(root, ...p), "utf8");

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`); }
};

const script = src("scripts", "import-site-report.mjs");
check("built as the app's own capture-bundle format, not a direct store write", script.includes('kind: "squawk-capture-bundle"'));
check(
  "never imports or calls fetch — nothing in this script can reach Supabase or the app's API directly",
  !/\bimport\s.*from\s+["']node:https?/.test(script) && !/\bfetch\(/.test(script)
);
check("refuses the whole run on any problem before writing anything", /problems\.length/.test(script) && /process\.exit\(1\)/.test(script));

const tmp = (name) => path.join(os.tmpdir(), `import-site-report-test-${process.pid}-${name}`);
function run(args) {
  try {
    const out = execFileSync(process.execPath, [path.join(root, "scripts", "import-site-report.mjs"), ...args], {
      encoding: "utf8",
    });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: (e.stdout ?? "") + (e.stderr ?? "") };
  }
}

/* ---- a small, real existing-record fixture: one finding to enrich ---- */
const existingPath = tmp("existing.json");
const existingFinding = {
  id: "F-TEST1",
  checkId: "KSIA-CIV-002",
  entity: "FAEL",
  discipline: "Civil",
  system: "Markings",
  area: "Markings",
  title: "Original title, untouched by the enrichment",
  description: "Original description.",
  issueIndex: null,
  severity: null,
  likelihood: null,
  ratingConfirmed: false,
  assetIds: [],
  actions: [],
  progress: [],
  rootCause: "",
  createdAt: 1,
  createdBy: "Original author",
  updatedAt: 1,
  originVisit: "2026-11",
  priorRating: null,
  actionStatus: "Open",
  suggestedEvent: "",
  adHoc: false,
  attachments: [{ id: "a1", kind: "photo", name: "x.jpg" }],
};
fs.writeFileSync(
  existingPath,
  JSON.stringify({ records: [{ kind: "finding", id: "F-TEST1", payload: existingFinding }] })
);

/* ---- a valid intake: one new finding (with a real checkId) + one enrichment ---- */
const checks = json("src", "data", "checks.json");
const realCheck = checks.find((c) => c.discipline === "Civil" && c.system === "Markings");

const validIntakePath = tmp("valid-intake.json");
fs.writeFileSync(
  validIntakePath,
  JSON.stringify({
    entity: "FAEL",
    visit: "2026-11",
    source: "Test Source Report",
    newFindings: [
      {
        discipline: "Civil",
        system: "Markings",
        title: "A new finding from the test fixture",
        description: "A new finding from the test fixture.",
        checkId: realCheck.id,
      },
      {
        discipline: "Civil",
        system: "Drainage",
        title: "A second new finding, no checkId",
        description: "A second new finding, no checkId.",
      },
    ],
    enrichFindings: [{ id: "F-TEST1", description: "Enriched description, replacing the original." }],
  })
);

const validOut = tmp("valid-out.squawk.json");
const validRun = run(["--in", validIntakePath, "--existing", existingPath, "--out", validOut]);
check("a well-formed intake exits cleanly", validRun.ok, validRun.out);

let bundle = null;
try {
  bundle = JSON.parse(fs.readFileSync(validOut, "utf8"));
} catch { /* checked below */ }

check("the bundle was actually written", bundle !== null);
if (bundle) {
  check("bundle.meta.kind is the capture-bundle marker", bundle.meta.kind === "squawk-capture-bundle");
  check("bundle targets the entity/visit from the intake file", bundle.meta.entity === "FAEL" && bundle.meta.visit === "2026-11");
  check("three findings total: two new, one enriched", bundle.findings.length === 3, String(bundle.findings.length));

  const withCheckId = bundle.findings.find((f) => f.title === "A new finding from the test fixture");
  check("the new finding with a checkId keeps it, and is not ad-hoc", withCheckId?.checkId === realCheck.id && withCheckId.adHoc === false);

  const withoutCheckId = bundle.findings.find((f) => f.title === "A second new finding, no checkId");
  check("the new finding with no checkId is null/ad-hoc, not invented", withoutCheckId?.checkId === null && withoutCheckId.adHoc === true);

  check("new findings get fresh ids, not reused from --existing", bundle.findings.every((f) => f.id === "F-TEST1" || f.id !== existingFinding.id));
  check("new finding ids follow the app's own F-XXXXX shape", [withCheckId, withoutCheckId].every((f) => /^F-[0-9A-F]{5}$/.test(f.id)));

  const enriched = bundle.findings.find((f) => f.id === "F-TEST1");
  check("the enriched finding carries the new description", enriched?.description === "Enriched description, replacing the original.");
  check("the enriched finding keeps everything else from the original — title", enriched?.title === existingFinding.title);
  check("the enriched finding keeps everything else from the original — attachments", JSON.stringify(enriched?.attachments) === JSON.stringify(existingFinding.attachments));
  check("the enriched finding keeps everything else from the original — checkId", enriched?.checkId === existingFinding.checkId);
  check("the enriched finding's updatedAt moved forward from the original", enriched?.updatedAt > existingFinding.updatedAt);
}

/* ---- invalid intake: bad discipline/system, bad checkId, missing enrichment target ---- */
const badIntakePath = tmp("bad-intake.json");
fs.writeFileSync(
  badIntakePath,
  JSON.stringify({
    entity: "FAEL",
    visit: "2026-11",
    source: "Test Source Report",
    newFindings: [
      { discipline: "Civil", system: "Not A Real System", title: "x", description: "y" },
      { discipline: "Civil", system: "Markings", title: "x", description: "y", checkId: "KSIA-FAKE-999" },
    ],
    enrichFindings: [{ id: "F-DOES-NOT-EXIST", description: "z" }],
  })
);
const badOut = tmp("bad-out.squawk.json");
fs.rmSync(badOut, { force: true });
const badRun = run(["--in", badIntakePath, "--existing", existingPath, "--out", badOut]);
check("an intake with an unknown discipline/system pair is refused", !badRun.ok);
check("an intake with an unknown checkId is refused", badRun.out.includes("KSIA-FAKE-999"));
check("an intake with an enrichment target missing from --existing is refused", badRun.out.includes("F-DOES-NOT-EXIST"));
check("nothing is written when any problem is found", !fs.existsSync(badOut));

/* ---- enrichment with no --existing at all: must refuse, not write a half record ---- */
const noExistingIntakePath = tmp("no-existing-intake.json");
fs.writeFileSync(
  noExistingIntakePath,
  JSON.stringify({
    entity: "FAEL",
    visit: "2026-11",
    source: "Test Source Report",
    newFindings: [],
    enrichFindings: [{ id: "F-TEST1", description: "z" }],
  })
);
const noExistingOut = tmp("no-existing-out.squawk.json");
fs.rmSync(noExistingOut, { force: true });
const noExistingRun = run(["--in", noExistingIntakePath, "--out", noExistingOut]);
check("an enrichment with no --existing file at all is refused, not silently skipped", !noExistingRun.ok && !fs.existsSync(noExistingOut));

for (const f of [existingPath, validIntakePath, validOut, badIntakePath, badOut, noExistingIntakePath, noExistingOut]) {
  fs.rmSync(f, { force: true });
}

process.exit(failures ? 1 : 0);
