/* SUBMISSION-READY REPORT RULES (src/lib/reportModel.ts) — behavioural. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as M from "../src/lib/reportModel.ts";
import * as IC from "../src/lib/interviewClaim.ts";
import { SEVERITIES, LIKELIHOODS, bandFor, BAND_AS_PRIORITY } from "../src/lib/risk.ts";
import { priorityFor } from "../src/lib/reviewRisk.ts";

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const report = fs.readFileSync(path.join(here, "..", "src", "components", "ReviewRiskReport.tsx"), "utf8");
const page = fs.readFileSync(path.join(here, "..", "src", "app", "report", "page.tsx"), "utf8");

/* file name */
const fn = M.controlledFilename({ airportShort: "OR Tambo", discipline: "Civil", status: "Interim", issueDate: "2026-12-05", revision: 1 });
check("controlled filename follows the pattern", fn === "TPJV_OR-Tambo_Civil_Asset-Assurance_Review_2026-12-05_R01.pdf");
check("unsafe characters are removed and the extension is not doubled", !/[\\/:*?"<>|\s]/.test(M.controlledFilename({ airportShort: "A/B:C", discipline: "Civil .pdf", status: "Interim", issueDate: "2026-12-05", revision: 2 })) && !/\.pdf\.pdf$/.test(M.controlledFilename({ airportShort: "A", discipline: "x.pdf", status: "Interim", issueDate: "2026-12-05", revision: 2 })));
check("an unrecorded issue date is not replaced by today's", M.controlledFilename({ airportShort: "A", discipline: "B", status: "Interim", issueDate: "", revision: 1 }).includes("Undated"));

/* status */
check("no approval means Interim, never Final", M.statusFor(null) === "Interim" && M.statusFor({ approvedBy: "A", approvedAt: "" }) === "Interim");
check("approval by a named person on a date means Final", M.statusFor({ approvedBy: "A", approvedAt: "2026-12-05" }) === "Final");
check("an unapproved export cannot be issued as Final", !M.canExport([], "Final", { approved: false, warningsAcknowledged: true }).ok && M.canExport([], "Interim", { approved: false, warningsAcknowledged: false }).ok);
check("a warning acknowledgement never replaces the approval", !M.canExport([{ level: "warning", code: "x", message: "" }], "Final", { approved: false, warningsAcknowledged: true }).ok);
check("a blocker stops even an Interim export", !M.canExport([{ level: "blocker", code: "x", message: "" }], "Interim", { approved: false, warningsAcknowledged: true }).ok);

/* revisions */
const r1 = M.issueRevision([], { status: "Interim", issueDate: "2026-12-05", snapshot: "A", airportShort: "OR Tambo", discipline: "Civil" });
const r2 = M.issueRevision(r1.register, { status: "Interim", issueDate: "2026-12-06", snapshot: "B", airportShort: "OR Tambo", discipline: "Civil" });
const r3 = M.issueRevision(r2.register, { status: "Interim", issueDate: "2026-12-09", snapshot: "A", airportShort: "OR Tambo", discipline: "Civil" });
check("changed content becomes a new revision; the issued one is untouched", r2.issued.revision === 2 && r2.register[0].snapshot === "A" && r2.register[0].filename === r1.issued.filename);
check("re-downloading the same issued content keeps its filename and content", r3.reused && r3.issued.filename === r1.issued.filename && r3.register.length === 2);

/* classification and counts */
check("missing evidence is 'Verification pending', not a non-compliance", M.classOf({ findingType: "needs-evidence" }) === "Verification pending" && M.classOf({ findingType: "non-compliance" }) === "Confirmed non-compliance");
const mixed = [{ findingType: "needs-evidence" }, { findingType: "observation" }, { findingType: "non-compliance" }, { findingType: "compliant" }];
check("each finding is counted once, and compliant ones are in none of the three", JSON.stringify(M.classCounts(mixed)) === JSON.stringify({ nonCompliance: 1, observation: 1, pending: 1 }));

/* urgency */
const unassessed = Array.from({ length: 59 }, () => ({ severity: null, likelihood: null, timeline: undefined }));
const msg = M.urgencyStatement(M.assessment(unassessed));
check("59 unassessed timeframes say so, not 'nothing urgent'", /Urgency assessment incomplete/.test(msg) && /59 findings awaiting assessment/.test(msg) && !/nothing urgent|no immediate/i.test(msg));
check("'no immediate items' appears only when every timeframe is assessed", /No immediate items/.test(M.urgencyStatement(M.assessment([{ severity: null, likelihood: null, timeline: "Long term" }]))));
check("the report uses that sentence", /urgencyStatement\(assessment\(findings\)/.test(report) && !/Nothing urgent recorded/.test(report));

/* multi-select */
const cc = M.countByCategory([{ cats: ["A", "B", "A"] }, { cats: ["A"] }, { cats: [] }]);
check("a finding counts once per category, and totals may exceed the findings", cc.counts.get("A") === 2 && cc.counts.get("B") === 1 && cc.categorised === 2 && cc.sum === 3);

/* action plan */
check("an empty or placeholder Action plan column disappears", !M.actionPlanColumn([{ actionPlan: "" }, { actionPlan: "—" }, { actionPlan: "Not yet planned" }, {}]).show);
check("a populated inline Action plan column is capped at 15%", M.actionPlanColumn([{ actionPlan: "Reseal joints" }]).widthPct === 15);

/* risk matrix */
let allCells = true;
for (const s of SEVERITIES) for (const l of LIKELIHOODS) {
  const band = bandFor(s, l);
  if (priorityFor({ severity: s, likelihood: l })?.priority !== BAND_AS_PRIORITY[band]) allCells = false;
}
check("all 25 matrix cells give the same priority as the authoritative matrix", allCells);

/* AI proposals */
let p = M.propose("Old text.", "New text.", "t1", "AI");
check("a proposal changes nothing until approved", M.reportTextFor(p) === "Old text.");
check("an approval needs a named approver and is kept in the history", M.reportTextFor(M.decide(p, "approved", "t2", "")) === "Old text." && M.reportTextFor(M.decide(p, "approved", "t2", "Sarel")) === "New text." && M.decide(p, "approved", "t2", "Sarel").history.length === 2);
check("a rejected proposal leaves the original", M.reportTextFor(M.decide(p, "rejected", "t2", "Sarel")) === "Old text.");

/* photos */
check("the original upload is chosen over the thumbnail", M.pickPhotoSource({ dataUrl: "big", thumbDataUrl: "small" }).original && !M.pickPhotoSource({ thumbDataUrl: "small" }).original);
check("effective resolution comes from source pixels and printed width", M.effectiveDpi(1800, 152.4) === 300 && M.photoQuality(M.effectiveDpi(600, 152.4)) === "low" && M.photoQuality(250) === "good");

/* readiness */
const base = { airportName: "O.R. Tambo International Airport", disciplineName: "Civil Infrastructure", auditPeriod: "Sep 2026", issueDate: "2026-12-05", preparedBy: "Sarel", findings: [] };
check("complete identification has no blockers", M.readiness(base).every((x) => x.level !== "blocker"));
check("missing airport name blocks an Interim export; a missing issue date only blocks a Final issue", M.readiness({ ...base, airportName: "", issueDate: null }).filter((x) => x.level === "blocker").length === 1 && M.readiness({ ...base, issueDate: null }, "Final").some((x) => x.code === "issue-date" && x.level === "blocker"));
check("unassessed risk and timeframe are warnings, and a draft placeholder is a blocker", (() => {
  const r = M.readiness({ ...base, findings: [{ id: "f1", title: "TBC", description: "x", severity: null, likelihood: null }] });
  return r.some((x) => x.code === "risk" && x.level === "warning") && r.some((x) => x.code === "placeholder" && x.level === "blocker" && x.findingId === "f1");
})());

check("editorial checks: '[…]', '(see )' and repeated sentences are caught", (() => {
  const r = (d) => M.readiness({ ...base, findings: [{ id: "f", title: "t", description: d, severity: null, likelihood: null }] });
  const rep = "The drainage inlet is blocked and water ponds after rain at the apron edge. ";
  return r("Detail [\u2026] pending").some((x) => x.code === "placeholder") && r("As noted (see ).").some((x) => x.code === "placeholder") && r(rep + rep).some((x) => x.code === "repeated") && !r(rep).some((x) => x.code === "repeated");
})());
check("pending rows are counted as evidence requests or verification rows, document conflicts apart", (() => {
  const p = M.pendingBreakdown([{ findingType: "needs-evidence", description: "Provide the inspection records" }, { findingType: "needs-evidence", description: "Confirm the strip width on site" }]);
  return p.evidenceRequests === 1 && p.verificationRows === 1 && M.isDocumentConflict({ findingType: "observation", description: "The two registers conflict" }) && !M.isDocumentConflict({ findingType: "non-compliance", description: "conflict" });
})());

check("a Final issue needs a named approver who is not the preparer", M.approverIsIndependent("Thabile", "Sarel") && !M.approverIsIndependent("sarel ", "Sarel") && !M.approverIsIndependent("", "Sarel") && !M.approverIsIndependent(null, "Sarel"));
check("document control: the page records issued revisions, gates Final on the approver and passes the approval to the report", /issueRevision\(register/.test(page) && /approverIsIndependent\(approver, auditor\)/.test(page) && /data-testid="doc-approver"/.test(page) && /approval=\{mode === "Final" && approved/.test(page) && /statusFor\(approval\)/.test(report));

check("the report has a contents list whose links all land on a section, and register refs link to the finding's detail row", (() => {
  const ids = [...report.matchAll(/\["(sec-[a-z]+)",/g)].map((m) => m[1]);
  return /data-testid="report-contents"/.test(report) && ids.length >= 6 && ids.every((i) => report.includes(`id="${i}"`)) && /link=\{`f-\$\{f\.id\}`\}/.test(report) && (report.match(/anchor=\{`f-\$\{f\.id\}`\}/g) ?? []).length === 3; /* findings, awaiting-evidence and compliant-notes tables */
})());

check("a finding never prints its note twice, and a note over the limit is flagged to shorten", (() => {
  const t = "The transformer rooms at Substations 1 and 8 were physically inspected during the walkabout. Records were not available for verification.";
  const a = IC.dedupeLeadNote(t, t.toUpperCase().replace(/\./g, ""));
  const b = IC.dedupeLeadNote("Displayed status not correct", "Displayed status not correct. PLC needs updating after the generator project.");
  const c = IC.dedupeLeadNote(t + " " + t, "");
  const long = "x".repeat(IC.LONG_NOTE_CHARS + 20);
  return a.note === "" && a.lead.length > 0 && b.lead.startsWith("Displayed status not correct. PLC") && b.note === "" && c.lead === t && M.readiness({ ...base, findings: [{ id: "f", title: "t", description: long, severity: null, likelihood: null }] }).some((x) => x.code === "long-note");
})());
check("the report cell keeps heading and note apart only when they differ", /dedupeLeadNote\(stripRepeatedTail/.test(report));

check("identical evidence requests are listed once, and identical findings are flagged, not deleted", (() => {
  const e = { title: "Transformer oil test reports", documentNo: "", revision: "", system: "Transformers", requestedFrom: "M&E" };
  const d = M.dedupeEvidence([e, { ...e, title: "transformer oil test reports." }, { ...e, title: "UPS maintenance contract" }]);
  const F = (id, t) => ({ id, system: "Substations", title: t, description: "", severity: null, likelihood: null });
  const t = "Substation Condition and Compliance Transformer room extractor off on entry - manually";
  const ids = M.duplicateFindingIds([F("a", t), F("b", t + "."), F("c", "Something else entirely about drainage")]);
  const r = M.readiness({ ...base, findings: [F("a", t), F("b", t)] }).filter((x) => x.code === "duplicate-finding");
  return d.length === 2 && ids.length === 1 && ids[0] === "b" && r.length === 1 && r[0].level === "warning" && /dedupeEvidence\(/.test(report);
})());

check("the same evidence under General and a specific system is one request; repeated sentences print once", (() => {
  const e = { title: "Oil separator cleaning records", documentNo: "", revision: "", requestedFrom: "M&E" };
  const d = M.dedupeEvidence([{ ...e, system: "General" }, { ...e, system: "Markings" }, { ...e, title: "Other record", system: "General" }]);
  const s1 = "Audit check: Oil leakage was observed beneath the separator during the walkabout.";
  const s2 = "Evidence review: Oil separator cleaning records were not available for verification.";
  const r = IC.dedupeLeadNote(`${s1} ${s2}`, `${s1} ${s2} Follow up with the contractor.`);
  const all = `${r.lead} ${r.note}`;
  return d.length === 2 && d[0].system === "Markings" && all.split("Audit check:").length === 2 && all.split("Evidence review:").length === 2 && all.includes("Follow up with the contractor.");
})());

check("a note over the limit prints as whole sentences with an abridged marker; short notes are untouched", (() => {
  const sent = "The oil separator cleaning records for the airside workshop were not available for verification on the day.";
  const long = Array(10).fill(0).map((_, i) => sent.replace("workshop", "workshop " + i)).join(" ");
  const a = IC.abridgeNote(long);
  const body = a.replace(IC.ABRIDGED_MARK, "").trim();
  const one = "x".repeat(IC.ABRIDGE_MAX + 50);
  return IC.abridgeNote(sent) === sent && body.length <= IC.ABRIDGE_MAX && body.endsWith(".") && a.endsWith(IC.ABRIDGED_MARK) && IC.abridgeNote(one).length < one.length && /abridgeNote\(d\.note\)/.test(report);
})());

check("page one is the dashboard, the timeline / root-cause / impact summaries and the copyright notice; a forced page break follows it and the contents and all detail start on page two; the report is never called interim", (() => {
  const i = report.indexOf("Copyright and limitations"), n = report.indexOf('className="rr-newpage"'), j = report.indexOf('data-testid="report-contents"'), t = report.indexOf("<TaggedList title=\"Immediate safety concerns\"");
  return i > 0 && n > i && j > n && t > n && /\.rr-annexure, \.rr-newpage \{ break-before: page/.test(report) && /\.rr-annexure, \.rr-newpage/.test(fs.readFileSync(path.join(here, "..", "src", "lib", "reportPdf.ts"), "utf8")) && !/[Ii]nterim (report|status|, system)/.test(report) && !/by \{auditor/.test(report) && report.indexOf("Findings by timeline") < n && report.indexOf("By root cause") < n && report.indexOf("By impact area") < n && report.indexOf("Findings by timeline") < i;
})());

const F2 = (id, type, description) => ({ id, findingType: type, title: description.slice(0, 40), description, severity: null, likelihood: null });
const codesOf = (fs_) => M.readiness({ ...base, findings: fs_ }).map((x) => `${x.code}:${x.findingId}`);
check("readiness warns on cut-off text, a non-compliance that reads compliant, and a Requires-evidence row that records a sighting; clean rows raise none", (() => {
  const c = codesOf([
    F2("a", "observation", "The precision approach path indicator (P."),
    F2("b", "non-compliance", "Walkabout: the windsock is installed and in serviceable condition, the fabric is intact."),
    F2("c", "needs-evidence", "Interviewee reports regular inspections. Audit check: red paint worn across the band (from the photograph)."),
    F2("d", "non-compliance", "Grass was encroaching onto the asphalt runway edge, with loose aggregate at the edge."),
    F2("e", "needs-evidence", "Interviewee reports regular inspections, aligned with Policy: D060 014M clause 4.1 (monthly inspection)."),
  ]);
  return c.includes("cut-text:a") && c.includes("nc-reads-compliant:b") && c.includes("sighting-needs-evidence:c") && !c.some((x) => /:(d|e)$/.test(x) && /cut-text|nc-reads|sighting/.test(x));
})());
const storeSrc = fs.readFileSync(path.join(here, "..", "src", "lib", "store.ts"), "utf8");
const issuesSrc = fs.readFileSync(path.join(here, "..", "src", "app", "(app)", "issues", "page.tsx"), "utf8");
check("another airport's check id can never be saved: written own-airport at the source, on every add and edit, and healed on load", /label: `\$\{portalIdFor\(entityCode, c\.id\)\} \u2014/.test(issuesSrc) && (storeSrc.match(/ownAirportRefs\(/g) ?? []).length >= 3 && /localiseRefsFor\(f\.title/.test(storeSrc));
check("the pending stand-in is not printed beside real text", /main\.text !== PENDING_PLACEHOLDER \|\| lead\.length === 0/.test(report));

check("abridging shortens the policy-clause list first, so what was SEEN survives (ORT-CIV-O-035 shape)", (() => {
  const t = "Interviewee reports regular inspections and planned maintenance in place, and that tender evaluation for fence repairs is in progress, aligned with Policy: D060 014M clause 4.7.2 (monthly roadway (RDS) inspection; three-yearly visual assessment), D060 009M clause 4.17.2 (roads in the markings asset group), D060 005M clause 4.6.32 (herbicide along shoulders) and D060 012M clause 4.5 (ponding risk addressed the same operational day, stormwater inspected at the stated frequencies). Walkabout: Photos confirm the perimeter wall razor coils and steel brackets are corroded, with rust staining along the wall top, which supports the repeat finding that the perimeter is not at the required standard (ORTIA-CIV-P01, D060 014M clause 4.7.2). They also confirm that some sections have already been replaced with new coils, so repair work is in progress, which agrees with the capital project the interviewee described. Trees close behind the wall need to be checked against the clearance requirement.";
  const a = IC.abridgeNote(t);
  return t.length > IC.ABRIDGE_MAX && a.includes("razor coils and steel brackets are corroded") && a.includes("Trees close behind the wall") && a.includes("aligned with the cited Policy clauses") && !a.includes("D060 009M clause 4.17.2") && a.length < t.length && a.endsWith(IC.ABRIDGED_MARK);
})());

check("a photograph is captioned with what was SEEN, not with the interviewee's claim", (() => {
  const t = "Interviewee reports regular inspections and planned maintenance in place. Walkabout: Photos confirm the perimeter wall razor coils and steel brackets are corroded, with rust staining along the wall top.";
  const s = IC.sightingSentence(t);
  return /^Photos confirm the perimeter wall razor coils/.test(s) && IC.sightingSentence("Interviewee reports regular inspections and planned maintenance in place.") === null && /sightingSentence\(/.test(report);
})());

/* the report itself */
check("the report is titled Asset Assurance Audit Report and shows its status", /Asset Assurance Audit Report/.test(report) && !/Root Cause Report/.test(report) && /data-testid="report-status"/.test(report));
check("the PDF uses the controlled file name, not the old generic one", /issueRevision\(/.test(page) && /res\.issued\.filename/.test(page) && !/Root-cause-report-/.test(page));

console.log(failures === 0 ? "\nREPORT MODEL OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
