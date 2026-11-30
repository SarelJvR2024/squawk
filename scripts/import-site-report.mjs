#!/usr/bin/env node
/** Turn a third-party auditor's site report (Adrian Barnes' PDFs are the
 *  first case — a photo, a one-line finding, a "Risk –" note, sometimes an
 *  ACSA management comment) into a Squawk capture bundle, the same safe
 *  union-by-id import format scripts/import-faor-hazards.mjs already uses
 *  and the Team screen's "Merge a file" button already knows how to read.
 *
 *  THIS SCRIPT DOES NOT READ THE PDF OR DECIDE WHAT ANYTHING MEANS. Reading
 *  the report, writing each finding as one audit-grade sentence, picking its
 *  discipline/system from the canonical list in src/data/checks.json, and
 *  deciding whether it is new or an enrichment of something already
 *  captured — that stays a judgement call made by whoever (or whichever
 *  Claude session) is doing the import, every time, same as
 *  import-faor-hazards.mjs never decided what a hazard event said. This
 *  script's only job is the mechanical, error-prone part: shape that
 *  judgement into a Finding object Squawk's own types agree with, catch a
 *  discipline/system pair that does not exist, catch an id collision, and
 *  write the bundle file. Get the judgement wrong and this script will
 *  faithfully write the wrong thing — it is a shape-and-safety net, not a
 *  reviewer.
 *
 *  WHY A BUNDLE, NOT A DIRECT WRITE (same reasoning as import-faor-hazards.mjs,
 *  restated because it matters more here): a bundle goes through mergeBundle()
 *  on import, which unions by id and only ever lets a newer updatedAt win —
 *  so importing a report twice, or onto a device mid-audit, cannot lose
 *  anything either side already holds. It also means a human looks at the
 *  Team screen's import summary and taps the button — nothing in this
 *  pipeline writes to the live shared record on its own.
 *
 *  INPUT — an "intake" JSON, built by hand each time a report comes in:
 *  {
 *    "entity": "FAEL",                  // programme.json entity code
 *    "visit": "2026-11",                // originVisit
 *    "source": "Adrian Barnes — site visual compliance observation, 5–6 Nov 2026",
 *    "newFindings": [
 *      {
 *        "discipline": "Civil",         // must exist in checks.json
 *        "system": "Aprons",            // must exist for that discipline
 *        "title": "...",
 *        "description": "...",
 *        "checkId": "KSIA-CIV-039"      // optional — only when confident;
 *                                       // null/omitted leaves it ad-hoc
 *      }
 *    ],
 *    "enrichFindings": [
 *      { "id": "F-Q019Q", "description": "..." }  // full replacement text,
 *                                                  // not a diff — see below
 *    ]
 *  }
 *
 *  `enrichFindings` needs the CURRENT record to merge onto (title,
 *  discipline, attachments, everything this script was not told to change),
 *  so pass --existing pointing at a fresh pull for the same entity/visit —
 *  e.g. the JSON body of a POST to /api/sync with records:[] — or
 *  scripts/supabase-admin.mjs read --entity <code> --visit <id> --kind finding.
 *  An enrichment whose id is not found there fails the whole run rather than
 *  silently writing a half-built record — same "stop before anything is
 *  sent" rule as supabase-admin.mjs's batch-write.
 *
 *  Run:
 *    node scripts/import-site-report.mjs --in <intake.json> [--existing <pull.json>] [--out <path>]
 *
 *  Then: open the Team screen in the app and use "Merge a file" with the
 *  path this prints. */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "..");

function flag(args, name) {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
}

/** The canonical discipline -> system list, straight from the checks this
 *  entity actually has — not restated here, so it can never drift from the
 *  real taxonomy. A discipline/system pair that is not in this set is almost
 *  certainly a typo or an invented category, and gets refused before
 *  anything is written, same spirit as the no-merge-field guard in
 *  supabase-admin.mjs. */
function loadTaxonomy() {
  const checks = JSON.parse(readFileSync(join(REPO_ROOT, "src/data/checks.json"), "utf8"));
  const bySystem = new Map(); // "Discipline|System" -> true
  for (const c of checks) bySystem.set(`${c.discipline}|${c.system}`, true);
  return bySystem;
}

/** The set of check ids that actually exist, for the same reason: a typo'd
 *  checkId would silently leave a finding pointing at nothing. */
function loadCheckIds() {
  const checks = JSON.parse(readFileSync(join(REPO_ROOT, "src/data/checks.json"), "utf8"));
  return new Set(checks.map((c) => c.id));
}

const uid = () => {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().slice(0, 5);
};

function newFindingId(taken) {
  let id;
  do {
    id = `F-${uid()}`;
  } while (taken.has(id));
  taken.add(id);
  return id;
}

function loadExistingFindingIds(existingPath) {
  const ids = new Set();
  if (!existingPath) return ids;
  const parsed = JSON.parse(readFileSync(existingPath, "utf8"));
  const records = Array.isArray(parsed) ? parsed : parsed.records;
  for (const r of records ?? []) {
    if (r.kind === "finding") ids.add(r.payload.id);
  }
  return ids;
}

function existingFindingById(existingPath) {
  const map = new Map();
  if (!existingPath) return map;
  const parsed = JSON.parse(readFileSync(existingPath, "utf8"));
  const records = Array.isArray(parsed) ? parsed : parsed.records;
  for (const r of records ?? []) {
    if (r.kind === "finding") map.set(r.payload.id, r.payload);
  }
  return map;
}

function baseFinding(entity, visit, source, now, overrides) {
  return {
    checkId: null,
    entity,
    discipline: "",
    system: "",
    area: "",
    title: "",
    description: "",
    issueIndex: null,
    severity: null,
    likelihood: null,
    ratingConfirmed: false,
    assetIds: [],
    actions: [],
    progress: [],
    rootCause: "",
    createdAt: now,
    updatedAt: now,
    createdBy: source,
    originVisit: visit,
    priorRating: null,
    actionStatus: "Open",
    suggestedEvent: "",
    adHoc: overrides.checkId == null,
    attachments: [],
    ...overrides,
  };
}

function main() {
  const args = process.argv.slice(2);
  const inPath = flag(args, "in");
  if (!inPath) {
    console.error(
      "Usage: node scripts/import-site-report.mjs --in <intake.json> [--existing <pull.json>] [--out <path>]"
    );
    process.exit(1);
  }
  const existingPath = flag(args, "existing");
  const intake = JSON.parse(readFileSync(inPath, "utf8"));

  const { entity, visit, source } = intake;
  if (!entity || !visit || !source) {
    console.error('Intake file needs "entity", "visit" and "source".');
    process.exit(1);
  }

  const taxonomy = loadTaxonomy();
  const checkIds = loadCheckIds();
  const takenIds = loadExistingFindingIds(existingPath);
  const existingById = existingFindingById(existingPath);
  const now = Date.now();
  const findings = [];
  const problems = [];

  for (const [i, nf] of (intake.newFindings ?? []).entries()) {
    const where = `newFindings[${i}]`;
    if (!nf.discipline || !nf.system || !nf.title || !nf.description) {
      problems.push(`${where}: missing discipline, system, title or description.`);
      continue;
    }
    if (!taxonomy.has(`${nf.discipline}|${nf.system}`)) {
      problems.push(`${where}: "${nf.discipline}" / "${nf.system}" is not a discipline/system pair in checks.json.`);
      continue;
    }
    if (nf.checkId && !checkIds.has(nf.checkId)) {
      problems.push(`${where}: checkId "${nf.checkId}" does not exist in checks.json.`);
      continue;
    }
    findings.push(
      baseFinding(entity, visit, source, now, {
        id: newFindingId(takenIds),
        discipline: nf.discipline,
        system: nf.system,
        area: nf.area ?? "",
        title: nf.title,
        description: nf.description,
        checkId: nf.checkId ?? null,
      })
    );
  }

  for (const [i, ef] of (intake.enrichFindings ?? []).entries()) {
    const where = `enrichFindings[${i}]`;
    if (!ef.id || !ef.description) {
      problems.push(`${where}: missing id or description.`);
      continue;
    }
    const orig = existingById.get(ef.id);
    if (!orig) {
      problems.push(
        `${where}: "${ef.id}" was not found in --existing. Pass a fresh pull for this entity/visit, or drop this entry.`
      );
      continue;
    }
    findings.push({ ...orig, ...ef, updatedAt: now });
  }

  if (problems.length) {
    console.error("Refusing to write a bundle — every problem below must be fixed first:\n");
    for (const p of problems) console.error("  - " + p);
    process.exit(1);
  }

  if (!findings.length) {
    console.error("Nothing to write — newFindings and enrichFindings were both empty.");
    process.exit(1);
  }

  const bundle = {
    meta: {
      kind: "squawk-capture-bundle",
      version: 1,
      entity,
      visit,
      exportedBy: source,
      exportedAt: now,
      counts: { responses: 0, findings: findings.length, hazards: 0, verifications: 0 },
      photographsNotUploaded: 0,
    },
    visit: { responses: {}, verifications: {}, captures: [], feedback: {}, adhoc: [], systems: {} },
    findings,
    hazards: [],
    safetyFindings: [],
    interviewDays: [],
    siteDays: [],
    evidenceItems: [],
    ppeChecks: [],
    siteAccessLogs: [],
    toolboxTalks: [],
    incidentReports: [],
    attendanceRegisters: [],
  };

  const outPath = flag(args, "out") || join(REPO_ROOT, `${entity}_${visit}_site-report-import.squawk.json`);
  writeFileSync(outPath, JSON.stringify(bundle, null, 2));

  const newCount = (intake.newFindings ?? []).length;
  const enrichCount = (intake.enrichFindings ?? []).length;
  console.log(`Wrote ${newCount} new finding(s) and ${enrichCount} enrichment(s) to ${outPath}`);
  console.log(`entity=${entity} visit=${visit}`);
  console.log(`Import it from the Team screen's "Merge a file" button.`);
}

main();
