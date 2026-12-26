/* ALL AUDITS IN ONE WORKBOOK — src/lib/exportAll.ts. Real execution: builds the
   actual sheets from two audits' data and reads cells back by header.

     node --import ./tests/alias.mjs tests/exportall.test.mjs */
import "@/lib/store";

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else { failures++; console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`); }
};

const all = await import("../src/lib/exportAll.ts");
const reg = await import("../src/lib/register.ts");

const checks = reg.checksAt("FALE");
const c1 = checks[0].id;
const c2 = checks[1].id;
const col = (s, h) => s.columns.findIndex((c) => c.header === h);
const cell = (s, row, h) => { const i = col(s, h); if (i < 0) throw new Error(`no column ${h} in ${s.name}`); return row[i]; };

const RESP = (checkId, over = {}) => ({
  checkId, compliance: null, fieldCompliance: null, evidenceStatus: null, evidenceStatusNote: "",
  evidencePendingNote: "", evidenceProves: "", evidenceVerdict: null, siteInspection: null,
  combinedComment: "", combinedCommentAt: null, observation: "", fieldObservation: "",
  evidencePicked: [], issuesPicked: [], walkaboutPicked: null, attachments: [], captured: false,
  capturedBy: "", ...over,
});
const FINDING = (over = {}) => ({
  id: "f", checkId: c1, entity: "FALE", originVisit: "2026-09", discipline: "Electrical", system: "AGL",
  area: "Airside", title: "t", description: "d", issueIndex: null, severity: null, likelihood: null,
  ratingConfirmed: false, createdAt: 1, createdBy: "Sarel", actions: [], ...over,
});
const EVIDENCE = (over = {}) => ({
  id: "DOC-TEST1", entity: "FALE", originVisit: "2026-09", title: "Test document", documentNo: "",
  revision: "", documentDate: null, requestedAt: null, requestedFrom: "", receivedAt: null,
  receivedFrom: "", receivedBy: "", medium: null, isOriginal: false, returnedAt: null, returnedTo: "",
  unavailableAt: null, unavailableReason: "", analysisAt: null, analysisNote: "", insufficientAt: null,
  insufficientReason: "", checkIds: [], attachments: [], signature: null, notes: "", createdAt: 1,
  updatedAt: 1, ...over,
});

const state = {
  byVisit: {
    "FALE/2025-09": { responses: { [c1]: RESP(c1, { compliance: "NC", observation: "NOV desk note", captured: true }) }, verifications: {}, captures: [] },
    "FALE/2026-09": { responses: { [c1]: RESP(c1, { compliance: "C", observation: "SEP desk note", fieldCompliance: "C", fieldObservation: "SEP walk note", captured: true }) }, verifications: {}, captures: [] },
    "FALE/2027-03": { responses: {}, verifications: {}, captures: [] },
  },
  findings: [
    FINDING({ id: "ok1", findingType: "compliant", title: "Lamps fine", description: "All lamps lit, tested 12 Sep" }),
    FINDING({ id: "gone", findingType: "compliant", title: "Deleted", description: "x", deletedAt: 5 }),
    FINDING({ id: "nc1", findingType: "non-compliance", originVisit: "2025-09", title: "Cracked", description: "crack" }),
  ],
  hazards: [],
  evidenceItems: [
    EVIDENCE({ checkIds: [c1], complianceRating: "nonCompliant" }),
    EVIDENCE({ id: "DOC-OTHER", entity: "FAOR", checkIds: [c1], complianceRating: "nonCompliant" }),
  ],
};

const parts = all.auditParts(state, null);
check("an audit with nothing captured is left out", parts.map((p) => p.visit).join() === "2025-09,2026-09");

const wb = all.allAuditsWorkbook(parts);
const by = Object.fromEntries(wb.map((s) => [s.name, s]));
check("the cover comes first and the review sheet second", wb[0].name === "About this export" && wb[1].name === "Compliance & notes");
check("the review sheet puts Entity and Audit in front of every row", by["Compliance & notes"].columns[0].header === "Entity" && by["Compliance & notes"].columns[1].header === "Audit");

const rv = by["Compliance & notes"];
const labels = parts.map((p) => p.label);
const sep = rv.rows.filter((r) => r[1] === labels[1]).find((r) => cell(rv, r, "Observation") === "SEP desk note");
check("each audit's desk note stays on its own audit's row", rv.rows.some((r) => r[1] === labels[0] && cell(rv, r, "Observation") === "NOV desk note") && !!sep);
check("the field note and field verdict sit beside the desk ones", cell(rv, sep, "Field observation") === "SEP walk note" && cell(rv, sep, "Field compliance") !== "" && cell(rv, sep, "Field compliance") != null);
check("both audits contribute a row for every check-point", rv.rows.length === 2 * checks.length, `${rv.rows.length} vs ${2 * checks.length}`);
check("the Status header no longer carries the audit name", col(rv, "Status") >= 0 && !rv.columns.some((c) => /^Status \(/.test(c.header)));

const sepC1 = rv.rows.find((r) => r[1] === labels[1] && cell(rv, r, "Check") === c1);
check("an Evidence item's own rating reaches the Evidence compliance column", cell(rv, sepC1, "Evidence compliance") === "Non-compliant", String(cell(rv, sepC1, "Evidence compliance")));
check("the Evidence axis worst-of's into Combined compliance even though the desk verdict alone is compliant", cell(rv, sepC1, "Combined compliance") === "Non-compliant", String(cell(rv, sepC1, "Combined compliance")));
check("an Evidence item belonging to a different entity is not threaded into this entity's audits", parts.every((p) => p.x.evidenceItems.every((e) => e.entity === "FALE")));

const cn = by["Compliant notes"];
check("compliant notes get their own sheet with the note text", cn.rows.length === 1 && cn.rows[0].includes("All lamps lit, tested 12 Sep"));
check("a deleted compliant note is not exported", !cn.rows.some((r) => r.includes("Deleted")));
check("compliant notes are not mixed into the findings sheet", !by["Findings"].rows.some((r) => r.includes("Lamps fine")) && by["Findings"].rows.some((r) => r.includes("Cracked")));
check("the findings sheet carries the audit columns too", by["Findings"].columns[0].header === "Entity" && by["Findings"].columns[1].header === "Audit");
check("airport-wide forms are not stacked per audit", !by["Interviews"] && !by["PPE checks"]);
check("the cover lists each audit with its counts", by["About this export"].rows.filter((r) => r[0] === "FALE").length === 2);

let threw = false;
try { all.allAuditsWorkbook(all.auditParts({ byVisit: {}, findings: [], hazards: [], evidenceItems: [] }, null)); } catch { threw = true; }
check("with nothing captured it says so instead of writing an empty file", threw);

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
