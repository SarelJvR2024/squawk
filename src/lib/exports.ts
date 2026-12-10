import type {
  AdHocItem,
  AnswerLibrary,
  Attachment,
  AttendanceRegister,
  Check,
  EvidenceItem,
  Finding,
  Hazard,
  IncidentReport,
  InterviewDay,
  PriorFinding,
  PossibleEvent,
  Response,
  MitigationAction,
  PpeCheck,
  RootCauseNote,
  SafetyFinding,
  Signature,
  SiteAccessLog,
  SiteDay,
  SystemAssessment,
  ToolboxTalk,
  Verification,
} from "./types";
import { apologiesOf } from "./attendanceRegister";
import { apologiesOf as interviewApologiesOf } from "./interviews";
import { PPE_ITEMS, PPE_ITEM_LABEL } from "./ppe";
import { BAND_AS_RATING, BAND_META, bandFor, cellCode, movement } from "./risk";
import { entity as entityOf, PROGRAMME_VISITS } from "./programme";
import { portalIdFor } from "./sites";
import { priorFor, checksAt } from "./register";
import { mappingFor } from "./crosswalk";
import { effectiveWalkOutcome, findingRiskFieldsFor, flattenProgress } from "./sharepoint";
import { docRefLabel } from "./library";
import { findingTypeFor } from "./reviewRisk";
import { findingRef, evidenceRef } from "./refNumbers";
import { EVIDENCE_COMPLIANCE_LABEL, disciplineFor } from "./evidence";
import { evidenceAxisFor, reviewCombinedCompliance } from "./review";
import * as erm from "./erm";

/** Who raised the hazard, spelled out for a reader of the workbook. */
const ORIGIN_TEXT: Record<Hazard["origin"], string> = {
  consolidated: "Consolidated from findings",
  field: "Seen on the walk",
  acsa: "Raised by ACSA in the closing session",
  tpjv: "Raised by TPJV",
};
import { photoFilename } from "./photos";
import type { CellValue, Sheet } from "./xlsx";
import { localDate } from "@/lib/attendance";

/** AN "INTERNAL WORKING AREA" ITEM IS NOT IN ANY EXPORT — see
 *  AdHocItem.internal's own note. "Not visible externally" was explicit, so
 *  every sheet that lists ad-hoc items filters through this rather than
 *  reading `a.internal` itself, the same way every other deliberate
 *  exclusion in this file is named once rather than repeated as a raw
 *  condition at each call site.
 *
 *  ONCE PROMOTED (`findingId` set) IT STOPS BEING EXCLUDED — at that point it
 *  is a real Finding and its evidence is meant to reach a report exactly the
 *  way a promoted (non-internal) walk item's always has; see
 *  hazardPhotoRefs in sharepoint.ts, which already walks `adhoc` by
 *  `findingId` regardless of this flag and must keep finding it. */
const externallyVisible = (a: AdHocItem): boolean => !a.internal || !!a.findingId;

/* The exports.
 *
 *  Two audiences. ACSA gets the register in the shape it already knows — the
 *  workbook Prince circulated — plus the findings and the closure position.
 *  TPJV gets the same thing as its own working record.
 *
 *  Two rules run through all of it:
 *
 *  1. A blank cell means "not captured", never "compliant". Where a status was
 *     not set the status column is empty and the row is still exported, because
 *     the gap is the point.
 *  2. Nothing is inferred. A suggested rating that the group never agreed is
 *     exported as a suggestion, in its own column, and the band columns stay
 *     empty — an export that quietly promoted a suggestion to a decision would
 *     be worse than no export at all.
 */

/* Which audit is being exported travels with the data. It used to be read from
   a module constant, so a workbook produced while looking at Cape Town would
   still have been titled and filenamed for King Shaka's September visit — the
   one sheet where getting the subject wrong is least recoverable, because it
   leaves the room. */
const visitLabel = (visitId: string) =>
  PROGRAMME_VISITS.find((v) => v.id === visitId)?.label ?? visitId;

const STATUS_WORD: Record<string, string> = {
  C: "Compliant",
  NC: "Non-compliant",
  "N/A": "Not applicable",
  NV: "Not available",
  OBS: "Observation",
};

const when = (ms: number | null | undefined) => (ms ? new Date(ms) : null);
const iso = (s: string) => (s ? new Date(`${s}T00:00:00`) : null);
const docs = (c: Check) =>
  c.acsaDocs.map((d) => `${d.doc}${d.clause ? ` cl. ${d.clause}` : ""}`).join("; ");

/** Asset links, as tags, for a workbook cell.
 *
 *  Tags only — the register is a separate file that gets replaced wholesale,
 *  and a name copied into the workbook would go stale the day it is. Blank
 *  where nothing is linked: plenty of findings are not about one asset, so an
 *  empty cell here is a legitimate answer and not an omission. */
function assetCell(ids: string[] | undefined): string {
  return (ids ?? []).join(", ");
}

export interface ExportInput {
  /** The entity and visit this export is of. Not optional — an export that
   *  cannot name its own subject should not be produced. */
  entity: string;
  visit: string;
  checks: Check[];
  responses: Record<string, Response>;
  findings: Finding[];
  /** The consolidated view of the same audit. Optional so an older caller —
   *  or a fixture written before the register existed — still produces a
   *  workbook, with an empty Hazards sheet rather than a crash. */
  hazards?: Hazard[];
  /** Things seen on the walk that the register does not cover. Optional for
   *  the same reason hazards are — an older caller still produces a workbook.
   *  They are NEVER folded into the register sheet or the completion figure:
   *  the whole value of an ad-hoc observation is that it was not on the list,
   *  and a row that cannot say so is a row that misrepresents our coverage. */
  adhoc?: AdHocItem[];
  prior: PriorFinding[];
  verifications: Record<string, Verification>;
  /** The asset systems' own ratings, keyed `${discipline}|${system}`. Optional
   *  for the same reason `adhoc` is — an older caller still produces a
   *  workbook, and an asset system nobody rated is reported as unrated rather
   *  than omitted. */
  systems?: Record<string, SystemAssessment>;
  /** Loaded lazily; when absent the evidence and issue labels fall back to indices. */
  library: Record<string, AnswerLibrary> | null;
  /** The four project-evidence forms — Sarel: "we should be able to review and
   *  generate system generated reports with signatures and timestamps." Each
   *  is entity-scoped on screen (see its own hook's note on why) but reported
   *  here filtered to THIS visit, same as every other sheet in this workbook —
   *  an export of one audit should say what that audit's forms captured, not
   *  the site's whole history. Optional for the same reason hazards/adhoc are:
   *  an older caller still produces a workbook, with these sheets empty rather
   *  than a crash. */
  safetyFindings?: SafetyFinding[];
  interviewDays?: InterviewDay[];
  siteDays?: SiteDay[];
  evidenceItems?: EvidenceItem[];
  /** The two forms added 1 October 2026 — PPE checks and the site access log
   *  — reported the same way as the four above: optional, filtered to this
   *  visit, empty sheet rather than a crash for an older caller. */
  ppeChecks?: PpeCheck[];
  siteAccessLogs?: SiteAccessLog[];
  /** TK-003 forms 5 and 6, added 2 October 2026 — reported the same way as
   *  PPE/site access: optional, filtered to this visit, empty sheet rather
   *  than a crash for an older caller. Daily closeout (form 8) has no sheet
   *  of its own, for the same reason the diary does not — both are fields
   *  on SiteDay itself, and "copy this closeout"/"copy this diary" on their
   *  own screens already get the text off the tablet. */
  toolboxTalks?: ToolboxTalk[];
  incidentReports?: IncidentReport[];
  /** Attendance registers, added 3 October 2026 — replaces SiteDay.entries
   *  as the live sign-in sheet. The old `attendanceSheet` below (reading
   *  SiteDay.entries) is untouched, for any day captured before the
   *  change; this is reported the same optional, filtered-to-visit way. */
  attendanceRegisters?: AttendanceRegister[];
}

/* ------------------------------------------------------------------ register */

/** One row per check-point, in the register's own shape, with the visit's capture
 *  alongside. This is the sheet that goes back to ACSA. */
export function registerSheet(x: ExportInput): Sheet {
  const rows = x.checks.map((c) => {
    const r = x.responses[c.id];
    const lib = x.library?.[c.id];
    const evidence = r?.evidencePicked
      .map((i) => lib?.EO[i]?.label ?? `#${i}`)
      .join("\n");
    const issues = r?.issuesPicked.map((i) => lib?.IO[i]?.finding ?? `#${i}`).join("\n");
    /* THE REVIEW SCREEN'S OWN FOUR-AXIS READING — same computation as
       sharepoint.ts's checkpoints loop, same reason: ReviewDetail.tsx's own
       on-screen strip already combines these for the app, and this sheet
       showed `fieldCompliance` but never `evidenceVerdict`'s own axis,
       `siteInspection`, or the combined reading at all — a reader had no
       way to see what the Review screen itself was reading for this check.
       `evidenceForCheck`'s own filter (every EvidenceItem naming this
       check, not scoped to this visit) matches that component exactly. */
    const itemsForCheck = (x.evidenceItems ?? []).filter((e) => e.checkIds.includes(c.id));
    const evidenceAxis = r ? evidenceAxisFor(r.evidenceVerdict, itemsForCheck) : null;
    const combinedCompliance = r
      ? reviewCombinedCompliance(r.compliance, evidenceAxis, r.siteInspection)
      : null;
    const walk =
      r?.walkaboutPicked !== null && r?.walkaboutPicked !== undefined
        ? (lib?.WO[r.walkaboutPicked]?.label ?? `#${r.walkaboutPicked}`)
        : "";
    const photos = r?.attachments.filter((a) => a.kind === "photo").length ?? 0;
    const voice = r?.attachments.filter((a) => a.kind === "voice").length ?? 0;

    return [
      portalIdFor(x.entity, c.id),
      c.discipline,
      c.system,
      c.area,
      c.assetClass,
      c.requirement,
      c.confirmedBy ?? "",
      /* Spelled out rather than left as the stored token. "none" in a cell
         reads as missing data; "nothing to see on site" is a finding about the
         check, and it is one an auditor should be able to sort on. */
      c.inspect === "reconcile"
        ? "Reconcile the record"
        : c.inspect === "examine"
          ? "Go and see"
          : c.inspect === "none"
            ? "Nothing to see on site"
            : "",
      c.complianceTest ?? c.evidenceExpected ?? "",
      c.vtype ?? "",
      c.target,
      c.acsaThreshold || "ACSA states no threshold",
      docs(c),
      /* A CONFLICT READS AS A CONFLICT IN THE WORKBOOK TOO. This column is
         where a reviewer at ACSA head office will meet it, and "FALE: yearly"
         beside a requirement headed "3 yearly" is a discrepancy they have to
         spot for themselves. Say it. */
      c.siteVariant?.conflict
        ? `CONFLICT (${c.siteVariant.conflict.direction}) — the check says "${c.siteVariant.conflict.checkSays}"; ${c.siteVariant.site} requires "${c.siteVariant.conflict.siteRequires}" per ${c.siteVariant.conflict.source}`
        : c.siteVariant
          ? `${c.siteVariant.site}: ${c.siteVariant.note}`
          : "",
      c.basis,
      c.basisConfidence === "medium" ? "cited at document level" : "",
      c.basisNote ?? "",
      c.acsaConflict,
      c.coverage,
      c.question,
      c.walkabout ?? "",
      priorFor(x.entity, c.discipline, c.system)?.key ?? "",
      /* Capture starts here. */
      r?.compliance ? STATUS_WORD[r.compliance] : "",
      /* Spelled out rather than "Yes": a reader scanning this column should
         not have to look up what a bare yes is answering. */
      r?.evidencePending ? "ACSA says compliant — evidence still to be produced" : "",
      /* THE INSPECTION SCREEN'S OWN, SEPARATE VERDICT — Response.fieldCompliance,
         never `compliance` above. Same STATUS_WORD vocabulary, its own column,
         because the two are deliberately independent answers to independent
         questions on independent screens (see fieldCompliance's doc comment in
         types.ts) and folding one into the other would throw that away. `null`
         (not yet answered on the walk) renders blank, same convention as the
         Status column just above. */
      r?.fieldCompliance ? STATUS_WORD[r.fieldCompliance] : "",
      /* THE EVIDENCE AXIS — worst of the auditor's own `evidenceVerdict` and
         any Evidence review document rated against this check; see this
         function's own note just above. NOT the same column as "Status"
         (the desk verdict) or "Field compliance" (the walk's own verdict)
         — a third, independent reading. */
      evidenceAxis ? STATUS_WORD[evidenceAxis] : "",
      /* THE REVIEWER'S OWN LATER JUDGMENT, set on Review after the visit —
         Response.siteInspection, never `fieldCompliance` above (that is the
         auditor's own verdict, set during the visit; this is a different
         person, a different moment). */
      r?.siteInspection ? STATUS_WORD[r.siteInspection] : "",
      /* THE WORST OF THE THREE COLUMNS ABOVE PLUS "Status" — exactly
         reviewCombinedCompliance(), same function the Review screen's own
         "Combined" cell calls. */
      combinedCompliance ? STATUS_WORD[combinedCompliance] : "",
      /* WHERE THE ASSET WAS INSPECTED, and it is a different column from
         `Area`. Area is ACSA's category on the register; this is the auditor's
         own words for where they were standing, which is the half that lets
         somebody walk back to the thing and close the finding. */
      r?.location?.trim() ?? "",
      r?.observation ?? "",
      r?.fieldObservation ?? "",
      evidence ?? "",
      issues ?? "",
      walk,
      photos || "",
      voice || "",
      /* Both halves, separately. A single "Captured: Yes" on a check that
         needs the record read AND the asset seen would tell ACSA the site
         verification happened when only one of the two did. */
      r?.deskDoneAt ? "Yes" : "No",
      r?.deskDoneBy ?? "",
      when(r?.deskDoneAt),
      r?.fieldDoneAt ? "Yes" : "No",
      r?.fieldDoneBy ?? "",
      when(r?.fieldDoneAt),
      r?.captured ? "Yes" : "No",
      r?.capturedBy ?? "",
      when(r?.capturedAt),
      /* NEVER r?.reviewStatus/reviewStatusNote/improvementFlag/improvementNote
         HERE. This is the client-facing register sheet — see
         Response.reviewStatus's own doc comment in types.ts. */
    ];
  });

  return {
    name: "Register",
    columns: [
      { header: "Check", width: 15 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Area", width: 20 },
      { header: "Class", width: 10 },
      { header: "Requirement", width: 58, wrap: true },
      /* From the register review, agreed 2026-09-10. These three sit next to
         the requirement rather than at the far right, because they are how the
         reader decides what to go and do about the row. "Verification type" is
         kept beside them deliberately, not replaced — it is ACSA's own column
         and their copy of the workbook has to reconcile against ours. */
      { header: "Confirmed by", width: 13 },
      { header: "On the walk", width: 15 },
      { header: "Compliant when", width: 66, wrap: true },
      { header: "Verification type", width: 22, wrap: true },
      { header: "Target / limit", width: 58, wrap: true },
      { header: "ACSA states", width: 58, wrap: true },
      { header: "ACSA document & clause", width: 34, wrap: true },
      { header: `Site variant (${x.entity})`, width: 46, wrap: true },
      { header: "External basis", width: 52, wrap: true },
      { header: "Citation confidence", width: 18, wrap: true },
      { header: "Caveat on the basis", width: 46, wrap: true },
      { header: "Document issue", width: 40, wrap: true },
      { header: "ACSA coverage", width: 13 },
      { header: "Question put to ACSA", width: 48, wrap: true },
      { header: "Walkabout instruction", width: 48, wrap: true },
      { header: "Mar 2025 finding", width: 14 },
      { header: `Status (${visitLabel(x.visit)})`, width: 16 },
      /* NEXT TO THE STATUS, NOT INSIDE IT. The status cell still reads exactly
         "Compliant", so every filter, count and pivot built on the four words
         keeps working; the caveat lives in its own column where adjacency
         makes it impossible to read the one without the other. This is the
         column an RFI gets generated from — filter it, and "Compliant when"
         above says what to ask each site for. */
      { header: "Evidence pending", width: 18, wrap: true },
      /* THE INSPECTION SCREEN'S OWN VERDICT — not a rename or a mirror of
         "Status" above. Named the way sharepoint.ts's FIELD_CANDIDATES for
         this field already does, so a reader who has met the column on the
         portal recognises it here too. */
      { header: "Field compliance", width: 16 },
      /* NAMED AFTER sharepoint.ts's OWN FIELD_CANDIDATES for these three, so
         a reader who has met them on the portal recognises them here too —
         same reasoning as "Field compliance" just above. */
      { header: "Evidence compliance", width: 16 },
      { header: "Site inspection compliance", width: 18 },
      { header: "Combined compliance", width: 16 },
      { header: "Where it was inspected", width: 28 },
      { header: "Observation", width: 60, wrap: true },
      /* THE INSPECTION SCREEN'S OWN NOTE — Response.fieldObservation, never
         `observation` above, same reasoning as "Field compliance" right
         beside it: an independent question answered on an independent
         screen. Sarel: "the note populated there is from the interview of
         the audit check, it should not be populated here. We must be able
         to capture separate notes for the audit check and or the
         inspection. The reports will pick up both notes separately." */
      { header: "Field observation", width: 60, wrap: true },
      { header: "Evidence requested", width: 42, wrap: true },
      { header: "Issues found", width: 52, wrap: true },
      { header: "Walkabout observation", width: 38, wrap: true },
      { header: "Photos", width: 8 },
      { header: "Voice notes", width: 11 },
      { header: "Desk done", width: 10 },
      { header: "Desk done by", width: 22 },
      { header: "Desk done at", width: 13 },
      { header: "Site seen", width: 10 },
      { header: "Site seen by", width: 22 },
      { header: "Site seen at", width: 13 },
      { header: "Complete", width: 10 },
      { header: "Completed by", width: 22 },
      { header: "Completed at", width: 13 },
    ],
    rows,
  };
}

/* ------------------------------------------------------------------ findings */

export function findingsSheet(x: ExportInput): Sheet {
  const rows = x.findings.map((f) => {
    const agreed = f.ratingConfirmed;
    const band = agreed ? bandFor(f.severity, f.likelihood) : null;
    const suggested = !agreed ? cellCode(f.severity, f.likelihood) : null;
    /* Movement compares like with like: the 2025 rating against this visit's
       band expressed in the same vocabulary. See BAND_AS_RATING. */
    const move =
      agreed && f.priorRating && band ? movement(f.priorRating, BAND_AS_RATING[band]) : null;
    return [
      f.id,
      /* THE REPORT REFERENCE NUMBER (src/lib/refNumbers.ts), "ORT-CIV-F-012" —
         found missing from this sheet by the standing sync-integrity review
         within hours of the field landing: it printed on the PDF report and
         the Triage table, but a reader cross-referencing from the printed
         report to this workbook had no column to find it by. Same
         findingRef() the UI itself calls, not a second hand-rolled format. */
      findingRef(f),
      f.checkId ? portalIdFor(x.entity, f.checkId) : "",
      f.discipline,
      f.system,
      f.area,
      f.title,
      f.description,
      /* Agreed rating: empty unless the group actually clicked the cell. */
      agreed ? f.severity : "",
      agreed ? f.likelihood : "",
      agreed ? cellCode(f.severity, f.likelihood) : "",
      band ?? "",
      band ? BAND_META[band].label : "",
      band ? BAND_META[band].strategy : "",
      /* And the suggestion, kept separate so nobody mistakes one for the other. */
      suggested ?? "",
      agreed ? "Agreed by the audit team" : "Suggested — not yet agreed",
      assetCell(f.assetIds),
      f.rootCause,
      /* THE REVIEW RISK-FIELDS ADDENDUM'S OWN FOUR — found missing from
         both this sheet and the SharePoint sync by the standing
         sync-integrity review (see sharepoint.ts's own
         findingRiskFieldsFor for that side's fix). This sheet is one row
         PER FINDING, so unlike the portal's hazard-aggregated version
         there is no aggregation question here — these are exactly this
         finding's own values. */
      (f.rootCauseCategories ?? []).join(", "),
      (f.impactAreas ?? []).join(", "),
      f.rootCauseNote ?? "",
      f.rootCauseNote ? (f.rootCauseConfirmed ? "Confirmed with airport" : "Not yet confirmed") : "",
      /* THE REVIEW REDESIGN'S OWN REMEDIATION-URGENCY FIELD (PR #264) —
         found missing from this sheet by the standing sync-integrity
         review within hours of the field landing. One row per finding
         here, so this is exactly this finding's own value — no
         aggregation question, same reasoning as the four fields above. */
      f.timeline ?? "",
      /* Action & improvement plan — Sarel: "this will be the action plan
         for the airports to improve the asset assurance." One row per
         finding here too, so this is exactly this finding's own value,
         same as timeline just above — no aggregation question. */
      f.actionPlan ?? "",
      /* CRITICAL / SAFETY — the Issues screen's own two tags (build prompt
         8, 22 Nov 2026), found missing from this sheet and the SharePoint
         sync by the standing sync-integrity review within hours of the
         fields landing. One row per finding here too, so this is exactly
         this finding's own flag — no aggregation question, same reasoning
         as timeline/actionPlan just above. Absent-means-false, same
         convention as the field itself. */
      f.critical ? "Yes" : "No",
      f.safetyTag ? "Yes" : "No",
      /* CITE A PROCEDURE — Finding.citedDocs (Library, build prompt 9),
         found missing from this sheet and the SharePoint sync by the
         standing sync-integrity review within hours of the field
         landing. One row per finding here too — this finding's own
         citations, no aggregation question. Same docRefLabel() the UI
         itself renders (ReviewRiskPanel's chips), not a second
         hand-rolled format. */
      (f.citedDocs ?? []).map(docRefLabel).join("; "),
      /* Several actions now, each with its own discipline, owner, date and
         status — flattened the same way the asset-system assessment sheet
         already flattens MitigationAction[], one line each, so a reader
         used to that sheet reads this one the same way. MUST STAY IDENTICAL
         to sharepoint.ts's flattenActions (not called directly from here —
         see that function's own comment for why) and to the Hazard sheet's
         copy of this same template just below: the system tag included here
         is exactly the fix for a bug that happened precisely because this
         template lives in three places that drifted. */
      f.actions
        .map((m) => `${m.system ? `[${m.system}] ` : ""}${m.discipline ? `${m.discipline} — ` : ""}${m.action} · ${m.owner || "NO OWNER"} · ${m.dueDate || "NO TARGET DATE"} · ${m.status}`)
        .join("\n"),
      [...new Set(f.actions.map((m) => m.owner).filter(Boolean))].join("\n"),
      [...new Set(f.actions.map((m) => iso(m.dueDate)).filter(Boolean))].join("\n"),
      f.actionStatus,
      /* ACSA's one Progress/Update cell, carrying the whole log — each entry
         dated and attributed, because a cell that has been typed over cannot
         say when a finding moved or who said so. EXACT SAME flattenProgress()
         sharepoint.ts/this file's own Verification.discussionLog already
         use, not a hand-rolled copy — this cell omitted ProgressNote.outcome
         for three weeks after flattenProgress() itself gained it (found by
         the standing sync-integrity review), the same "duplicated template,
         one copy gets the fix" pattern MitigationAction.system's own fix
         exists to guard against. */
      flattenProgress(f.progress),
      f.priorRating ?? "",
      move ?? "",
      f.importKey
        ? "Imported, TPJV-proposed (observation pack)"
        : f.adHoc
          ? "Ad-hoc (raised in the field)"
          : "From a check-point",
      /* Where this finding ended up on the hazard register, and the event
         somebody named for it at the check. Without these a reader holding the
         Findings sheet cannot tell whether a finding was consolidated or
         overlooked, and "not grouped" is itself a finding about the audit. */
      (x.hazards ?? []).find((h) => h.findingIds.includes(f.id))?.id ?? "Not grouped",
      f.suggestedEvent,
      /* The photographs behind this finding, by their captions. A count alone
         tells a reader there is evidence but not what it shows, and the
         workbook is where most people will meet it. */
      photosFor(x, f.checkId).length,
      /* The files, so a reader can go from this row straight to the images in
         the zip. */
      photosFor(x, f.checkId).map(photoFilename).join(" · "),
      photosFor(x, f.checkId)
        .map((a) => a.caption?.trim() || "(no caption)")
        .join(" · "),
      f.originVisit,
      f.createdBy,
      when(f.createdAt),
    ];
  });

  return {
    name: "Findings",
    columns: [
      { header: "Finding", width: 12 },
      { header: "Report ref", width: 14 },
      { header: "Check", width: 15 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Area", width: 20 },
      { header: "Title", width: 34, wrap: true },
      { header: "Finding as recorded", width: 62, wrap: true },
      { header: "Severity", width: 18 },
      { header: "Likelihood", width: 18 },
      { header: "Matrix cell", width: 11 },
      { header: "Band", width: 9 },
      { header: "Band meaning", width: 26 },
      { header: "Strategy (B170 001M)", width: 44, wrap: true },
      { header: "Suggested cell (not agreed)", width: 20 },
      { header: "Rating state", width: 26 },
      { header: "Assets", width: 34, wrap: true },
      { header: "Root cause", width: 26 },
      { header: "Root cause categories", width: 30, wrap: true },
      { header: "Impact areas", width: 30, wrap: true },
      { header: "Root cause note", width: 40, wrap: true },
      { header: "Root cause note confirmed", width: 18 },
      { header: "Timeline", width: 18 },
      { header: "Action plan", width: 40, wrap: true },
      { header: "Critical", width: 10 },
      { header: "Safety", width: 10 },
      { header: "Cited procedures", width: 34, wrap: true },
      { header: "Remediation action", width: 58, wrap: true },
      { header: "Owner", width: 30 },
      { header: "Due date", width: 12 },
      { header: "Action status", width: 15 },
      { header: "Progress / Update", width: 66, wrap: true },
      { header: "Mar 2025 rating", width: 15 },
      { header: "Movement", width: 13 },
      { header: "Origin", width: 26 },
      { header: "Consolidated into", width: 16 },
      { header: "Event proposed at the check", width: 44, wrap: true },
      { header: "Photographs", width: 12 },
      { header: "Photograph files", width: 44, wrap: true },
      { header: "Photograph captions", width: 60, wrap: true },
      { header: "Raised at visit", width: 14 },
      { header: "Raised by", width: 22 },
      { header: "Raised on", width: 12 },
    ],
    rows,
  };
}

/* ---------------------------------------------------------------- photographs */

/** Photographs attached to a check. Null checkId (an ad-hoc finding) has none
 *  of its own. */
function photosFor(x: ExportInput, checkId: string | null | undefined): Attachment[] {
  if (!checkId) return [];
  return (x.responses[checkId]?.attachments ?? []).filter((a) => a.kind === "photo");
}

/** Photographs attached directly to a Verification record — the Follow-up/
 *  Closure screen's own evidence (PR #148), kept apart from `photosFor`
 *  above on purpose: a verification's photographs prove THIS visit's
 *  closure of a CARRIED finding, not a check-point answer, so they are
 *  never folded into the register's own count. Same filter as `photosFor`
 *  — `kind === "photo"` only, `unavailable` still counted (the Photographs
 *  sheet below says which it is, same as every other photograph there). */
function verificationPhotosFor(x: ExportInput, portalId: string): Attachment[] {
  return (x.verifications[portalId]?.attachments ?? []).filter((a) => a.kind === "photo");
}

/** One row per photograph.
 *
 *  A photograph nobody indexed is a photograph nobody will find. This sheet is
 *  the index: what it shows, where it belongs, who said so and when it was
 *  taken. `Caption source` is not decoration — a caption an auditor wrote and
 *  one a model proposed and a person accepted are different evidence, and a
 *  reader is entitled to tell them apart. */
export function photographsSheet(x: ExportInput): Sheet {
  const rows: CellValue[][] = [];
  for (const c of x.checks) {
    const r = x.responses[c.id];
    if (!r) continue;
    for (const a of r.attachments) {
      if (a.kind !== "photo") continue;
      rows.push([
        /* The filename in the zip. This column is how somebody reading the
           workbook finds the actual photograph. */
        photoFilename(a),
        a.ref ?? "",
        portalIdFor(x.entity, c.id),
        /* Chandre Smit, reading the Electrical report, 31 October 2026: a
           walkabout photograph never showed Non-compliant at all, even
           where the caption plainly said so, because this sheet carried no
           Compliance column of its own — see sharepoint.ts's own
           evidenceValues()/effectiveWalkOutcome() for the live-sync half of
           the same fix. Same source per row below: the check's own
           r.compliance here, effectiveWalkOutcome(item) for a walk
           photograph, blank for a Verification or evidence-log document
           photograph — neither carries a Compliance-shaped verdict. */
        r.compliance ? STATUS_WORD[r.compliance] : "",
        c.discipline,
        c.system,
        c.area,
        /* WHERE IT WAS TAKEN, in the auditor's own words, and it is a different
           column from `Area` on purpose. Area is the register's category — a
           third of the values at KSIA are not places at all. This is the one a
           maintenance planner can act on. */
        a.location?.trim() ?? "",
        /* WHICH asset, as the auditor read it off the plate. Both blank is a
           legitimate answer — plenty of evidence is not about one asset — so
           these stay empty rather than shouting the way the caption column
           does. A missing caption IS a defect; a missing asset is not. */
        a.assetName?.trim() ?? "",
        a.assetRef?.trim() ?? "",
        a.caption?.trim() ?? "",
        a.caption?.trim()
          ? a.captionSource === "assistant"
            ? "Assistant, accepted by the auditor"
            : "Auditor"
          : "NO CAPTION",
        when(a.takenAt) ?? "",
        when(a.createdAt),
        a.createdBy,
        a.width && a.height ? `${a.width}×${a.height}` : "",
        a.bytes ? Math.round(a.bytes / 1024) : "",
        a.unavailable
          ? "No image stored"
          : a.cloudUrl
            ? "On the device and in the record store"
            : "On the device only",
        a.cloudUrl ?? "",
        "Register check-point",
      ]);
    }
  }
  /* Photographs attached to something seen on the walk. Same sheet, because a
     reader looking for an image should not have to know which of two places it
     was captured from — and the last column says which it was. */
  for (const item of x.adhoc ?? []) {
    if (!externallyVisible(item)) continue;
    /* SAME FALLBACK AS sharepoint.ts's evidenceValues() — a walk item's
       `description` ("what you found") is required and typed once; most of
       its photographs never get a caption of their own because that text
       already exists. Only used when a.caption is empty; a caption someone
       actually typed on the photo always wins. */
    const fallbackCaption = item.description?.trim() || "";
    for (const a of item.attachments) {
      if (a.kind !== "photo") continue;
      const caption = a.caption?.trim() || fallbackCaption;
      rows.push([
        photoFilename(a),
        a.ref ?? "",
        /* Same fix as sharepoint.ts's own CheckID column (see the comment
           there): once an office review sets item.checkId, this photo is
           evidence for that register check, not for the WALK- id it was
           typed under. The file's own name is untouched — only what this
           column says it is evidence for. */
        item.checkId ? portalIdFor(x.entity, item.checkId) : item.id,
        /* effectiveWalkOutcome(), not item.outcome raw — see that
           function's own note in sharepoint.ts: a walk item promoted to a
           finding reads NC here even where the three-way control itself
           was never tapped. */
        (() => {
          const o = effectiveWalkOutcome(item);
          return o ? STATUS_WORD[o] : "";
        })(),
        item.discipline ?? "",
        item.system ?? "",
        item.area,
        a.location?.trim() ?? "",
        a.assetName?.trim() ?? "",
        a.assetRef?.trim() ?? "",
        caption,
        a.caption?.trim()
          ? a.captionSource === "assistant"
            ? "Assistant, accepted by the auditor"
            : "Auditor"
          : caption
            ? "Carried from the record's own description — not captioned separately"
            : "NO CAPTION",
        when(a.takenAt) ?? "",
        when(a.createdAt),
        a.createdBy,
        a.width && a.height ? `${a.width}×${a.height}` : "",
        a.bytes ? Math.round(a.bytes / 1024) : "",
        a.unavailable
          ? "No image stored"
          : a.cloudUrl
            ? "On the device and in the record store"
            : "On the device only",
        a.cloudUrl ?? "",
        "Seen on the walk — NOT one of the register check-points",
      ]);
    }
  }
  /* Photographs attached directly on the Follow-up/Closure screen — a
     Verification's own evidence (PR #148). Same sheet as the other two: a
     photograph proves a prior finding was fixed in exactly the way one
     proves a check-point answer or a walk observation, and a reader should
     not have to know which screen captured it to find it here. */
  for (const p of x.prior ?? []) {
    const v = x.verifications[p.portalId];
    for (const a of v?.attachments ?? []) {
      if (a.kind !== "photo") continue;
      rows.push([
        photoFilename(a),
        a.ref ?? "",
        p.portalId,
        /* Blank, not guessed — a Verification's own `outcome` is Closed /
           Partially closed / Deferred, a different vocabulary from
           Compliance entirely (see sharepoint.ts's evidenceValues() call
           site for this same photograph, which sends `null` for the same
           reason). */
        "",
        p.discipline,
        p.assetSystem ?? p.assetSystemRecorded,
        /* PriorFinding carries no `area` of its own — see types.ts — so this
           stays blank rather than guessing one. */
        "",
        a.location?.trim() ?? "",
        a.assetName?.trim() ?? "",
        a.assetRef?.trim() ?? "",
        a.caption?.trim() ?? "",
        a.caption?.trim()
          ? a.captionSource === "assistant"
            ? "Assistant, accepted by the auditor"
            : "Auditor"
          : "NO CAPTION",
        when(a.takenAt) ?? "",
        when(a.createdAt),
        a.createdBy,
        a.width && a.height ? `${a.width}×${a.height}` : "",
        a.bytes ? Math.round(a.bytes / 1024) : "",
        a.unavailable
          ? "No image stored"
          : a.cloudUrl
            ? "On the device and in the record store"
            : "On the device only",
        a.cloudUrl ?? "",
        "Follow-up / Closure evidence — NOT one of the register check-points",
      ]);
    }
  }
  /* Photographs of a chain-of-custody document itself — EvidenceItem.
     attachments, the Evidence screen's TK-003 form 7 log. Same sheet as the
     other three sources: a reader should not have to know which screen
     captured a photograph to find it here. Same originVisit filter
     evidenceLogSheet's own rows already apply, and the same Check-column
     rule sharepoint.ts's matching fix uses — a document naming exactly one
     check gets that check's portal id; more than one or none falls back to
     the evidence log's own row key rather than guessing which check the
     photograph is really of. EvidenceItem carries no discipline/asset
     system/area of its own — see its own shape in types.ts — so those stay
     blank rather than invented. */
  for (const item of (x.evidenceItems ?? []).filter((e) => e.originVisit === x.visit)) {
    const singleCheckId = item.checkIds.length === 1 ? item.checkIds[0] : null;
    for (const a of item.attachments) {
      if (a.kind !== "photo") continue;
      rows.push([
        photoFilename(a),
        a.ref ?? "",
        singleCheckId ? portalIdFor(x.entity, singleCheckId) : item.id,
        /* Blank — an evidence-log document carries no Compliance verdict of
           its own, same reason as the Verification loop just above. */
        "",
        "",
        "",
        "",
        a.location?.trim() ?? "",
        a.assetName?.trim() ?? "",
        a.assetRef?.trim() ?? "",
        a.caption?.trim() ?? "",
        a.caption?.trim()
          ? a.captionSource === "assistant"
            ? "Assistant, accepted by the auditor"
            : "Auditor"
          : "NO CAPTION",
        when(a.takenAt) ?? "",
        when(a.createdAt),
        a.createdBy,
        a.width && a.height ? `${a.width}×${a.height}` : "",
        a.bytes ? Math.round(a.bytes / 1024) : "",
        a.unavailable
          ? "No image stored"
          : a.cloudUrl
            ? "On the device and in the record store"
            : "On the device only",
        a.cloudUrl ?? "",
        "Evidence log document (TK-003) — NOT one of the register check-points",
      ]);
    }
  }
  /* A FINDING'S OWN EVIDENCE — Finding.attachments, new (see that field's
     own doc comment in types.ts): photos and voice notes captured when a
     finding is raised, whether or not a check-point was ever picked. Same
     sheet as the other four sources, same reasoning: a reader should not
     have to know which screen captured a photograph to find it here.
     Compliance reads Non-compliant UNLESS the auditor has tagged the
     finding Observation on /review (Finding.findingType, read through
     findingTypeFor() like every other caller) — "Every Finding IS a
     non-compliance in this schema" stopped being true the moment that field
     existed. Blank for Observation, same convention an evidence-log
     document's own row already uses for "no Compliance verdict of its
     own" above, rather than inventing a value this column's vocabulary
     has no room for. */
  for (const f of x.findings) {
    /* SAME FALLBACK AS sharepoint.ts's evidenceValues() — a finding is typed
       up once, as its own description; the photograph is evidence FOR that
       description, not a second place to type the same thing again, so most
       never get their own caption. Only used when a.caption is empty; a
       caption someone actually typed on the photo always wins. */
    const fallbackCaption = f.description?.trim() || f.title || "";
    for (const a of f.attachments ?? []) {
      if (a.kind !== "photo") continue;
      const caption = a.caption?.trim() || fallbackCaption;
      rows.push([
        photoFilename(a),
        a.ref ?? "",
        f.checkId ? portalIdFor(x.entity, f.checkId) : f.id,
        /* 19 Nov 2026 — findingType grew a third value, "needs-evidence"
           ("Requires evidence to verify"), alongside the observation/
           non-compliance pair this was written for. This was a binary
           "not observation, so it must be NC" check; a needs-evidence
           finding fell into the NC branch and exported as a false
           Non-compliant verdict for something the auditor explicitly
           marked as unverified, not a violation. Now exhaustive, each
           findingType reading the STATUS_WORD its own Compliance
           equivalent already uses elsewhere in this file. */
        findingTypeFor(f) === "non-compliance" ? STATUS_WORD.NC : findingTypeFor(f) === "needs-evidence" ? STATUS_WORD.NV : "",
        f.discipline,
        f.system,
        f.area,
        a.location?.trim() ?? "",
        a.assetName?.trim() ?? "",
        a.assetRef?.trim() ?? "",
        caption,
        a.caption?.trim()
          ? a.captionSource === "assistant"
            ? "Assistant, accepted by the auditor"
            : "Auditor"
          : caption
            ? "Carried from the record's own description — not captioned separately"
            : "NO CAPTION",
        when(a.takenAt) ?? "",
        when(a.createdAt),
        a.createdBy,
        a.width && a.height ? `${a.width}×${a.height}` : "",
        a.bytes ? Math.round(a.bytes / 1024) : "",
        a.unavailable
          ? "No image stored"
          : a.cloudUrl
            ? "On the device and in the record store"
            : "On the device only",
        a.cloudUrl ?? "",
        f.checkId
          ? "Finding's own evidence — also tied to a register check-point"
          : "Finding's own evidence — NOT one of the register check-points",
      ]);
    }
  }

  return {
    name: "Photographs",
    columns: [
      { header: "File", width: 26 },
      { header: "Reference", width: 22 },
      { header: "Check", width: 15 },
      { header: "Compliance", width: 16 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Area", width: 20 },
      { header: "Where it was taken", width: 28 },
      { header: "Asset", width: 28 },
      { header: "Asset no. / ref", width: 18 },
      { header: "Caption", width: 62, wrap: true },
      { header: "Caption source", width: 30 },
      { header: "Taken", width: 18 },
      { header: "Attached", width: 18 },
      { header: "Attached by", width: 22 },
      { header: "Dimensions", width: 13 },
      { header: "Size (KB)", width: 10 },
      { header: "Where the image is", width: 34 },
      { header: "Record copy", width: 60 },
      { header: "Source", width: 46 },
    ],
    rows,
  };
}

/* --------------------------------------------------------- seen on the walk */

/** One row per thing seen on the walk that the register does not cover.
 *
 *  ITS OWN SHEET, and that is the point rather than a filing convenience. An
 *  ad-hoc observation put on the register sheet would be a 325th row on a
 *  324-row deliverable, and every count anybody took off that sheet would be
 *  wrong by however many we happened to see. Here it is unambiguous: this is
 *  what we found that nobody asked us to look for.
 *
 *  A cluster of these in one discipline is evidence about the check-list, not
 *  about the airport. Nothing computes that yet; the data is kept clean enough
 *  that it can be asked later. */
export function walkSheet(x: ExportInput): Sheet {
  const rows = (x.adhoc ?? []).filter(externallyVisible).map((a) => [
    a.id,
    a.importKey ? `${ORIGIN_TEXT[a.origin]} — Imported, TPJV-proposed` : ORIGIN_TEXT[a.origin],
    /* Blank is a real answer on all three. An observation nobody could
       attribute to a discipline is a normal state on a walk, and forcing one
       would put a guess in a client deliverable. */
    a.discipline ?? "",
    a.system ?? "",
    a.area,
    a.description,
    /* Through effectiveWalkOutcome(), not a.outcome raw — see that
       function's own note in sharepoint.ts: an item promoted to a finding
       (a.findingId set) reads NC here even where the three-way control was
       never explicitly tapped, the same fix the Evidence library's own
       Compliance column already got in sharepoint.ts. */
    (() => {
      const o = effectiveWalkOutcome(a);
      return o ? STATUS_WORD[o] : "";
    })(),
    a.note,
    a.attachments.filter((t) => t.kind === "photo").length,
    a.attachments.filter((t) => t.kind === "voice").length,
    /* Whether this observation became a finding. Empty means it has not — which
       is legitimate, and visible, rather than lost. */
    a.findingId ?? "",
    when(a.createdAt),
    a.createdBy,
  ]);

  return {
    name: "Seen on the walk",
    columns: [
      { header: "Item", width: 14 },
      { header: "Origin", width: 34 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Where", width: 26 },
      { header: "What was found", width: 66, wrap: true },
      { header: "Outcome", width: 16 },
      { header: "Notes", width: 50, wrap: true },
      { header: "Photographs", width: 12 },
      { header: "Voice notes", width: 12 },
      { header: "Raised as finding", width: 18 },
      { header: "Recorded", width: 18 },
      { header: "Recorded by", width: 22 },
    ],
    rows,
  };
}

/* ------------------------------------------------------------------- hazards */

/** Photographs behind a hazard: the ones on the checks its findings came from,
 *  de-duplicated. Two findings raised at one check share its photographs and a
 *  count that includes them twice is a count nobody can reconcile. */
function hazardPhotos(x: ExportInput, h: Hazard): Attachment[] {
  const seen = new Set<string>();
  const out: Attachment[] = [];
  for (const id of h.findingIds) {
    const f = x.findings.find((y) => y.id === id);
    if (!f?.checkId) continue;
    for (const a of photosFor(x, f.checkId)) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
  }
  return out;
}

/** One row per hazard, carrying BOTH rating instruments.
 *
 *  B170 001M and ACSA's enterprise risk matrix measure different things and
 *  neither is derived from the other, so they get their own columns and their
 *  own state column. The ERM columns are empty in this build and the state
 *  column says why in words — an empty band that reads like "no risk" is
 *  exactly the silent failure src/lib/erm.ts exists to prevent.
 *
 *  As on the findings sheet, an unagreed rating never reaches the rating
 *  columns. It goes in "Suggested cell", labelled. */
export function hazardsSheet(x: ExportInput): Sheet {
  const rows = (x.hazards ?? []).map((h) => {
    const agreed = h.ratingConfirmed;
    const band = agreed ? bandFor(h.severity, h.likelihood) : null;
    const suggested = !agreed ? cellCode(h.severity, h.likelihood) : null;
    const photos = hazardPhotos(x, h);
    const riskFields = findingRiskFieldsFor(h, x.findings);
    /* A soft-deleted finding's id is deliberately kept on its hazard's
       findingIds (store.ts's removeFinding) so a restore is complete — but
       that means the raw array can hold ids a soft-delete has already
       dropped from x.findings, and this sheet must not show a finding ID
       or count the deleted findings themselves say are "hidden everywhere
       else, including reports." Same live-lookup hazardPhotos() and
       findingRiskFieldsFor() already use above, not a third filter. */
    const liveFindingIds = h.findingIds.filter((id) => x.findings.some((f) => f.id === id));
    return [
      h.id,
      h.event,
      h.description,
      h.why,
      /* Every discipline the hazard spans, not the first one's. Two write-ups
         of one physical defect in two disciplines is the case consolidation
         exists for, and a single value throws that away. */
      h.disciplines.join(" · "),
      h.systems.join(" · "),
      /* WHICH PHYSICAL AREAS OF THE AIRPORT THIS EVENT WOULD REACH, and
         separately, IMPACTS THE REGISTER'S SYSTEMS DO NOT NAME — Hazard.
         areas/otherImpacts, see each field's own doc comment in types.ts.
         Never had a column on this sheet or a portal column either, found
         by the standing sync-integrity review — same bug class as
         MitigationAction.system before it. */
      h.areas.join(" · "),
      h.otherImpacts.join(" · "),
      /* THE REVIEW RISK-FIELDS ADDENDUM'S OWN FOUR, aggregated from this
         hazard's consolidated findings — same findingRiskFieldsFor()
         sharepoint.ts's own portal sync now uses, not a second
         hand-duplicated aggregation. See that function's own doc comment
         for the aggregation rules (union for the two multi-selects, a
         count for "confirmed" rather than one collapsed boolean). */
      riskFields.rootCauseCategories ?? "",
      riskFields.impactAreas ?? "",
      riskFields.rootCauseNote ?? "",
      riskFields.rootCauseConfirmed ?? "",
      /* THE REVIEW REDESIGN'S OWN REMEDIATION-URGENCY FIELD (PR #264) —
         found missing from this sheet and the portal within hours of the
         field landing, by the same standing sync-integrity review. The
         MOST URGENT of the hazard's consolidated findings' timelines —
         see findingRiskFieldsFor's own doc comment. */
      riskFields.timeline ?? "",
      riskFields.actionPlan ?? "",
      /* CRITICAL / SAFETY — same findingRiskFieldsFor() aggregation as the
         portal sync now uses: ANY of the hazard's consolidated findings
         flagged wins, not an average. Found missing from this sheet and
         the portal by the standing sync-integrity review within hours of
         the fields landing. */
      riskFields.critical ?? "",
      riskFields.safetyTag ?? "",
      /* CITE A PROCEDURE — same findingRiskFieldsFor() aggregation as the
         portal sync now uses: every DISTINCT citation across the hazard's
         consolidated findings, union/dedup same shape as the root-cause
         categories above. Found missing from this sheet and the portal
         by the standing sync-integrity review within hours of the field
         landing. */
      riskFields.citedDocs ?? "",
      h.disciplines.length,
      liveFindingIds.join(" · "),
      liveFindingIds.length,
      h.importKey ? `${ORIGIN_TEXT[h.origin]} — Imported, TPJV-proposed` : ORIGIN_TEXT[h.origin],
      h.immediate ? "Yes — end-of-week critical review" : "",
      /* ACSA's occurrence history. Four of B170's five likelihood levels are
         defined by whether the event has happened and how often, so a
         likelihood set without this is a judgement with its evidence missing. */
      h.occurrence,
      /* B170 001M — the instrument this build carries. */
      agreed ? h.severity : "",
      agreed ? h.likelihood : "",
      agreed ? cellCode(h.severity, h.likelihood) : "",
      band ?? "",
      band ? BAND_META[band].label : "",
      band ? BAND_META[band].strategy : "",
      suggested ?? "",
      agreed ? "Agreed by the audit team" : "Suggested — not yet agreed",
      /* ACSA's ERM matrix — a separate instrument, gated separately.
         J050 001FW cl. 9.2.2. Nothing here is derived from the B170 columns
         above: a carried likelihood that nobody agreed stays out, and the
         state column says which of the two reasons it is out for. */
      h.ermConfirmed ? (h.ermConsequence ?? "") : "",
      h.ermConfirmed ? (h.ermLikelihood ?? "") : "",
      h.ermConfirmed ? (erm.ermCell(h.ermConsequence, h.ermLikelihood) ?? "") : "",
      h.ermConfirmed ? (erm.ermPriority(h.ermConsequence, h.ermLikelihood) ?? "") : "",
      (() => {
        const p = h.ermConfirmed ? erm.ermPriority(h.ermConsequence, h.ermLikelihood) : null;
        return p ? erm.ERM_PRIORITY_META[p].tolerance : "";
      })(),
      (() => {
        const p = h.ermConfirmed ? erm.ermPriority(h.ermConsequence, h.ermLikelihood) : null;
        return p ? erm.ERM_PRIORITY_META[p].action : "";
      })(),
      /* Clause 9.1.2 — the reason the ERM rating is carried at all. */
      (() => {
        const p = h.ermConfirmed ? erm.ermPriority(h.ermConsequence, h.ermLikelihood) : null;
        if (!p) return "";
        return erm.entersAssurancePlan(p)
          ? "Yes — cl. 9.1.2, I and II as a minimum"
          : "No — below the cl. 9.1.2 threshold";
      })(),
      h.ermConfirmed
        ? h.ermLikelihoodAssumed
          ? "Agreed, but the likelihood was carried from B170 001M"
          : "Agreed by the audit team"
        : h.ermConsequence || h.ermLikelihood
          ? "Suggested — not yet agreed"
          : "Not rated on ERM",
      h.ratingRationale,
      assetCell(h.assetIds),
      h.rootCause,
      /* Same template, same reasoning, as the Finding sheet's own copy
         above — keep the two (and sharepoint.ts's flattenActions) in sync. */
      h.actions
        .map((m) => `${m.system ? `[${m.system}] ` : ""}${m.discipline ? `${m.discipline} — ` : ""}${m.action} · ${m.owner || "NO OWNER"} · ${m.dueDate || "NO TARGET DATE"} · ${m.status}`)
        .join("\n"),
      [...new Set(h.actions.map((m) => m.owner).filter(Boolean))].join("\n"),
      [...new Set(h.actions.map((m) => iso(m.dueDate)).filter(Boolean))].join("\n"),
      h.actionStatus,
      /* Their one Progress/Update cell, our whole log — EXACT SAME
         flattenProgress() as findingsSheet's own copy just above and
         sharepoint.ts's portal row, not a third hand-rolled template; see
         findingsSheet's own note on why. */
      flattenProgress(h.progress),
      h.note,
      when(h.reassessedAt) ?? "",
      h.reassessNote,
      photos.length,
      photos.map(photoFilename).join(" · "),
      photos.map((a) => a.caption?.trim() || "(no caption)").join(" · "),
      h.originVisit,
      h.createdBy,
      when(h.createdAt),
    ];
  });

  return {
    name: "Hazards",
    columns: [
      { header: "Hazard", width: 12 },
      { header: "Event", width: 44, wrap: true },
      { header: "Description", width: 58, wrap: true },
      { header: "What control failed, and what it protected", width: 58, wrap: true },
      { header: "Disciplines", width: 26, wrap: true },
      { header: "Asset systems", width: 30, wrap: true },
      { header: "Areas impacted", width: 30, wrap: true },
      { header: "Other impacts", width: 30, wrap: true },
      { header: "Root cause categories (findings)", width: 30, wrap: true },
      { header: "Impact areas (findings)", width: 30, wrap: true },
      { header: "Root cause note (findings)", width: 40, wrap: true },
      { header: "Root cause note confirmed (findings)", width: 20 },
      { header: "Timeline (findings)", width: 18 },
      /* Action & improvement plan — Sarel: "this will be the action plan
         for the airports to improve the asset assurance." Same
         findingRiskFieldsFor() aggregation as the row cell just below,
         kept paired with the sync-integrity review's other four so this
         sheet and the portal can never drift apart on it. */
      { header: "Action plan (findings)", width: 40, wrap: true },
      { header: "Critical (findings)", width: 14 },
      { header: "Safety (findings)", width: 14 },
      { header: "Cited procedures (findings)", width: 34, wrap: true },
      { header: "Disciplines spanned", width: 18 },
      { header: "Findings behind it", width: 30 },
      { header: "Findings", width: 10 },
      { header: "Origin", width: 26 },
      { header: "Immediate (critical review)", width: 26 },
      { header: "Occurrence history (ACSA)", width: 50, wrap: true },
      { header: "Severity (B170 001M)", width: 18 },
      { header: "Likelihood (B170 001M)", width: 18 },
      { header: "Matrix cell", width: 11 },
      { header: "Band", width: 9 },
      { header: "Band meaning", width: 26 },
      { header: "Strategy (B170 001M)", width: 44, wrap: true },
      { header: "Suggested cell (not agreed)", width: 20 },
      { header: "B170 001M rating state", width: 26 },
      { header: "Impact (ACSA ERM)", width: 18 },
      { header: "Likelihood (ACSA ERM)", width: 18 },
      { header: "ERM cell", width: 10 },
      { header: "ERM priority", width: 12 },
      { header: "ERM tolerance", width: 14 },
      { header: "ERM response (cl. 9.2.2)", width: 42, wrap: true },
      { header: "Combined Assurance Coverage Plan (cl. 9.1.2)", width: 38, wrap: true },
      { header: "ERM rating state", width: 48, wrap: true },
      { header: "Why the cell was agreed", width: 50, wrap: true },
      { header: "Assets", width: 34, wrap: true },
      { header: "Root cause", width: 26 },
      { header: "Treatment", width: 58, wrap: true },
      { header: "Owner", width: 30 },
      { header: "Due date", width: 12 },
      { header: "Action status", width: 15 },
      { header: "Progress / Update", width: 66, wrap: true },
      { header: "Consolidation note", width: 58, wrap: true },
      { header: "Re-read after the walk", width: 18 },
      { header: "What the re-read changed", width: 58, wrap: true },
      { header: "Photographs", width: 12 },
      { header: "Photograph files", width: 44, wrap: true },
      { header: "Photograph captions", width: 60, wrap: true },
      { header: "Raised at visit", width: 14 },
      { header: "Raised by", width: 22 },
      { header: "Raised on", width: 12 },
    ],
    rows,
  };
}

/* ------------------------------------------------------------------- closure */

export function closureSheet(x: ExportInput): Sheet {
  const rows = x.prior.map((p) => {
    const v = x.verifications[p.portalId];
    /* An unallocated finding names a building rather than a register asset
       system, so nothing covers it by definition and the column says so
       instead of reading as a coverage failure. */
    const map = mappingFor(p);
    const covering = x.checks.filter(
      (c) => c.discipline === p.discipline && map.systems.includes(c.system)
    );
    const nc = covering.filter((c) => x.responses[c.id]?.compliance === "NC").length;
    return [
      p.portalId,
      p.discipline,
      p.assetSystem ?? p.assetSystemRecorded,
      p.tolerance,
      p.observation,
      v?.outcome ?? "",
      v?.evidence ?? "",
      /* THE OTHER HALF OF THE SAME QUESTION — Verification.evidenceRequested:
         what was asked for, next to `evidence` (what has been received), so
         the pair reads as outstanding-against-in-hand rather than one column
         doing both jobs. Sarel: "both sections required." Trimmed, blank
         when unasked — same null/blank convention as `evidence`/`action`/
         `nextStep` around it. */
      v?.evidenceRequested?.trim() ?? "",
      /* WHETHER THAT REQUESTED EVIDENCE HAS ARRIVED — Verification.
         evidencePending, DELIBERATELY SEPARATE from Response.evidencePending
         (that one is this visit's own check-point answer; this one is about a
         CARRIED finding's closure proof). Absent-means-false, same as every
         other optional flag in this workbook (see Response.evidencePending's
         own cell above and `h.immediate` on the Hazards sheet): blank when
         not pending, so a blank cell never has to be read as "false" by a
         reader scanning past it. */
      v?.evidencePending ? "Pending — closure evidence requested, not yet received" : "",
      /* WHAT FIXES IT, and separately WHAT HAPPENS NEXT. ACSA's own sheet
         folds the two into one cell, which is how a finding regularly arrives
         at the next audit with the chase recorded and no remedy at all. */
      v?.action ?? "",
      v?.nextStep ?? "",
      /* THE HAZARDOUS EVENTS THIS FINDING COULD LEAD TO, one per line with its
         likelihood. Plural because one finding usually has more than one, and
         an audit that records only the worst over-rates the common case. An
         event nobody has rated says so rather than being left blank — blank
         would read as "no likelihood", which is not a state. */
      (v?.possibleEvents ?? [])
        .map((e) => `${e.event} · ${e.likelihood ?? "likelihood not agreed"}${e.note ? ` — ${e.note}` : ""}`)
        .join("\n"),
      /* ACSA's Progress/Update is one cell, so the log is flattened into it —
         their format, our history. Each entry keeps its date, its author and
         the outcome as it stood, because a cell that has been typed over
         cannot say when an item moved or who said so. */
      (v?.progress ?? [])
        .map(
          (n) =>
            `${localDate(n.at)} · ${n.by}${
              n.outcome ? ` · ${n.outcome}` : ""
            }: ${n.note}`
        )
        .join("\n"),
      /* THE ACSA DISCUSSION LOG — Verification.discussionLog, a SEPARATE
         append-only log from `progress` just above (the conversation itself,
         not what moved — see the field's own doc comment in types.ts).
         Flattened with the EXACT SAME flattenProgress() sharepoint.ts already
         uses for this field, not a second implementation that could drift
         from it. */
      flattenProgress(v?.discussionLog),
      /* THE EVIDENCE PHOTOS ATTACHED DIRECTLY ON THIS SCREEN — Verification.
         attachments, PR #148. Same count/files/captions convention as the
         Findings sheet's own three Photograph columns, and the same reason:
         a count alone says there is evidence but not what it shows. */
      verificationPhotosFor(x, p.portalId).length,
      verificationPhotosFor(x, p.portalId).map(photoFilename).join(" · "),
      verificationPhotosFor(x, p.portalId)
        .map((a) => a.caption?.trim() || "(no caption)")
        .join(" · "),
      v?.verifiedBy ?? "",
      when(v?.verifiedAt),
      covering.length,
      covering.length
        ? covering.map((c) => portalIdFor(x.entity, c.id)).join(", ")
        : map.type === "unmapped"
          ? "Unallocated — discipline lead assigns in the field"
          : map.type === "2025-only"
            ? "2025 only — not on this visit's checklist"
            : "No check covers this",
      nc,
      /* The coverage guard, carried into the export: closure cannot be evidenced
         against a check that is not being done. */
      covering.length === 0 && map.type !== "unmapped" ? "NOT COVERED THIS VISIT" : "",
      /* The crosswalk, as two columns at the far right so nothing that reads
         the sheet by position moves. */
      map.systems.join("; "),
      map.type,
    ];
  });

  return {
    name: "Closure",
    columns: [
      { header: "Prior finding", width: 13 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 30 },
      { header: "Mar 2025 rating", width: 15 },
      { header: "Finding as raised in Mar 2025", width: 66, wrap: true },
      { header: `Verification (${visitLabel(x.visit)})`, width: 16 },
      { header: "Evidence of closure", width: 58, wrap: true },
      { header: "Evidence requested", width: 42, wrap: true },
      { header: "Evidence pending", width: 18, wrap: true },
      { header: "Remediation action", width: 50, wrap: true },
      { header: "Next step", width: 44, wrap: true },
      { header: "Possible hazardous events", width: 62, wrap: true },
      { header: "Progress / Update", width: 66, wrap: true },
      { header: "ACSA discussion log", width: 66, wrap: true },
      { header: "Photographs", width: 12 },
      { header: "Photograph files", width: 44, wrap: true },
      { header: "Photograph captions", width: 60, wrap: true },
      { header: "Verified by", width: 22 },
      { header: "Verified on", width: 12 },
      { header: "Checks covering it", width: 16 },
      { header: "Which checks", width: 40, wrap: true },
      { header: "Of those, non-compliant", width: 20 },
      { header: "Coverage guard", width: 22 },
      { header: "Current asset system (mapped)", width: 30 },
      { header: "Mapping type", width: 14 },
    ],
    rows,
  };
}

/* ---------------------------------------------------------- evidence request */

/** One row per document asked for, which is what ACSA actually has to action.
 *  This is the list that leaves the room at the end of a workshop. */
export function evidenceRequestSheet(x: ExportInput): Sheet {
  const rows: (string | number | Date | null)[][] = [];
  /* THE STATE COLUMN IS THE POINT OF THIS SHEET, so it reads the pending flag
     as well as the compliance token. "Compliant, evidence pending" is a C with
     a flag on it, and a C that reached this sheet saying only "Requested"
     would be filed as a record somebody has in hand. */
  const state = (r: Response) =>
    r.compliance === "NV"
      ? "Outstanding — not produced during the audit"
      : r.evidencePending
        ? "Compliant on the auditor's assessment — record still to be produced"
        : "Requested";

  for (const c of x.checks) {
    const r = x.responses[c.id];
    if (!r) continue;
    const lib = x.library?.[c.id];

    if (r.evidencePicked.length) {
      for (const i of r.evidencePicked) {
        const e = lib?.EO[i];
        rows.push([
          portalIdFor(x.entity, c.id),
          c.discipline,
          c.system,
          e?.label ?? `Evidence item #${i}`,
          e?.hint ?? "",
          docs(c),
          state(r),
          r.capturedBy,
          when(r.capturedAt),
        ]);
      }
      continue;
    }

    /* A CHECK FLAGGED PENDING WITH NOTHING PICKED STILL GETS A ROW.
       This sheet used to be driven by evidencePicked alone, so an auditor who
       tapped "Compliant, evidence pending" without going on to name the record
       — which is most of them, because the flag is one tap in the bottom bar
       and the evidence list is a tab away — produced NO row here at all. The
       one register of what TPJV still has to chase left out exactly the checks
       it was told were outstanding. The row says the record was not named
       rather than pretending to know which one it is. */
    if (r.evidencePending) {
      rows.push([
        portalIdFor(x.entity, c.id),
        c.discipline,
        c.system,
        "Not named — the auditor flagged evidence outstanding without picking the record",
        "",
        docs(c),
        state(r),
        r.capturedBy,
        when(r.capturedAt),
      ]);
    }

    /* THE 2 OCTOBER REPLACEMENT, READ TOO — evidenceStatus is the current
       evidence question (see tests/evidencestatus.test.mjs); evidencePending
       above is the field it replaced on the check screen, kept working here
       only for audits already captured with the old tag. A check answered
       since the change carries evidenceStatus instead, and until now this
       sheet never looked at it — every "Pending" or "Not produced" flagged
       through the current UI produced no row here at all. Only the two
       states that still owe ACSA something get a row: "No evidence" says
       there is nothing to chase, and "Provided" says the chase is over. */
    if (r.evidenceStatus === "toBeProvided") {
      rows.push([
        portalIdFor(x.entity, c.id),
        c.discipline,
        c.system,
        r.evidencePendingNote || "Not named — flagged pending with no detail entered",
        "",
        docs(c),
        "Pending — ACSA to produce after the visit",
        r.capturedBy,
        when(r.capturedAt),
      ]);
    } else if (r.evidenceStatus === "specificNotAvailable") {
      rows.push([
        portalIdFor(x.entity, c.id),
        c.discipline,
        c.system,
        r.evidenceStatusNote || "Not named — flagged not produced with no detail entered",
        "",
        docs(c),
        "Outstanding — specific evidence not produced",
        r.capturedBy,
        when(r.capturedAt),
      ]);
    }
  }
  return {
    name: "Evidence request",
    columns: [
      { header: "Check", width: 15 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Record requested", width: 52, wrap: true },
      { header: "What makes it acceptable", width: 52, wrap: true },
      { header: "ACSA document & clause", width: 34, wrap: true },
      { header: "State", width: 40, wrap: true },
      { header: "Requested by", width: 22 },
      { header: "Requested on", width: 13 },
    ],
    rows,
  };
}

/* ------------------------------------------------- the project-evidence forms
 *
 *  Sarel: "the forms and registers is for evidence to record our project
 *  compliance and work done and attendance etc which we should be able to
 *  review and generate system generated reports with signatures and
 *  timestamps." Each sheet below is one of the four tablet forms these
 *  audits replaced a hardcopy for — ISF, interviews, attendance, the
 *  evidence log — filtered to this visit, same scope as every other sheet
 *  in this workbook. A signature prints as who signed and when, never the
 *  image itself: the workbook is the reviewable record, the image lives in
 *  the media store and the photograph sheets already index it. */

const sigCell = (s: Signature | null): string => (s ? `${s.signedName} · ${when(s.signedAt)}` : "");

/** An evidence item with no discipline of its own falls back to the
 *  discipline of a check it is linked to — same lookup useRefNumbers.ts's own
 *  disciplineOfCheck builds, kept local here since that module is
 *  client-only. */
function checkDisciplineOf(entity: string): (id: string) => string | undefined {
  const m = new Map<string, string>();
  for (const c of checksAt(entity)) m.set(c.id, c.discipline);
  return (id) => m.get(id);
}

/** ONE ROW PER IMMEDIATE SAFETY FINDING — the compliance clock SWP-07 sets,
 *  in the words a reviewer asks for: raised, notified, written up, closed. */
export function isfSheet(x: ExportInput): Sheet {
  const rows = (x.safetyFindings ?? [])
    .filter((f) => f.originVisit === x.visit)
    .map((f) => [
      f.id,
      when(f.raisedAt),
      f.raisedBy,
      f.recordedBy,
      f.location,
      f.locationDescription,
      f.discipline ?? "",
      f.assetSystems.join(", "),
      f.description,
      f.actualImpact,
      f.potentialImpact,
      f.riskToPersons,
      f.immediateAction,
      f.severity ?? "",
      f.likelihood ?? "",
      f.ratingConfirmed && bandFor(f.severity, f.likelihood)
        ? BAND_META[bandFor(f.severity, f.likelihood)!].label
        : "",
      f.rootCause,
      f.actions.map((a) => `${a.action} (${a.status})`).join("; "),
      f.urgency ?? "",
      f.notifiedTo,
      f.notifiedMethod ?? "",
      when(f.notifiedAt),
      f.writtenTo,
      when(f.writtenIssuedAt),
      f.acsaManagerName,
      f.authorisedBy,
      sigCell(f.authorisedSignature),
      f.findingId ?? "",
      f.closedAt ? "Closed" : "Open",
      when(f.closedAt),
      f.closureNote,
      f.attachments.length,
    ]);
  return {
    name: "Safety (ISF)",
    columns: [
      { header: "ISF", width: 12 },
      { header: "Raised", width: 16 },
      { header: "Raised by", width: 20 },
      { header: "Recorded by", width: 20 },
      { header: "Location", width: 26 },
      { header: "Location description", width: 30, wrap: true },
      { header: "Discipline", width: 18 },
      { header: "Asset system", width: 24 },
      { header: "Description", width: 50, wrap: true },
      { header: "Actual impact", width: 30, wrap: true },
      { header: "Potential impact", width: 30, wrap: true },
      { header: "Risk to persons", width: 40, wrap: true },
      { header: "Immediate action", width: 40, wrap: true },
      { header: "Severity", width: 18 },
      { header: "Likelihood", width: 18 },
      { header: "Rating", width: 12 },
      { header: "Root cause", width: 20 },
      { header: "Mitigating actions", width: 50, wrap: true },
      { header: "Urgency", width: 14 },
      { header: "Notified to", width: 20 },
      { header: "Notified by", width: 14 },
      { header: "Notified at", width: 16 },
      { header: "Written notice to", width: 20 },
      { header: "Written notice issued", width: 16 },
      { header: "ACSA area/dept manager", width: 22 },
      { header: "Authorised by", width: 20 },
      { header: "Authorised signature", width: 26 },
      { header: "Linked finding", width: 14 },
      { header: "Status", width: 10 },
      { header: "Closed", width: 16 },
      { header: "Closure note", width: 40, wrap: true },
      { header: "Photographs", width: 12 },
    ],
    rows,
  };
}

/** ONE ROW PER PERSON INTERVIEWED, across every day this visit opened —
 *  TK-003 form 2, and the signature is the mark against that statement. */
export function interviewsSheet(x: ExportInput): Sheet {
  const days = (x.interviewDays ?? []).filter((d) => d.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const d of days) {
    const apologies = interviewApologiesOf(d);
    for (const e of d.entries) {
      rows.push([
        d.id, d.date,
        e.name, e.role, e.location,
        when(e.startedAt), when(e.endedAt),
        "Interviewed", sigCell(e.signature), "",
      ]);
    }
    /* Somebody meant to be interviewed and not available — see the note on
       InterviewDay.apologies. Same columns as a held interview, not a
       second sheet, with Status telling the two apart. */
    for (const a of apologies) {
      rows.push([
        d.id, d.date,
        a.name, a.role, "",
        null, null,
        "Not available", "", a.reason,
      ]);
    }
    if (d.entries.length === 0 && apologies.length === 0) {
      rows.push([d.id, d.date, "", "", "", null, null, "", "", ""]);
    }
  }
  return {
    name: "Interviews",
    columns: [
      { header: "Day", width: 14 },
      { header: "Date", width: 12 },
      { header: "Name", width: 24 },
      { header: "Role", width: 22 },
      { header: "Location", width: 24 },
      { header: "Started", width: 16 },
      { header: "Ended", width: 16 },
      { header: "Status", width: 14 },
      { header: "Signed", width: 30 },
      { header: "Reason not interviewed", width: 26 },
    ],
    rows,
  };
}

/** ONE ROW PER PERSON ON SITE, across every day this visit opened —
 *  TK-003 form 3's attendance register and daily diary. */
export function attendanceSheet(x: ExportInput): Sheet {
  const days = (x.siteDays ?? []).filter((d) => d.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const d of days) {
    for (const e of d.entries) {
      rows.push([
        d.id,
        d.date,
        e.name,
        e.organisation,
        e.role,
        when(e.arrivedAt),
        when(e.departedAt),
        e.location,
        e.notes,
        sigCell(e.signature),
      ]);
    }
    if (d.entries.length === 0) {
      rows.push([d.id, d.date, "", "", "", null, null, "", "", ""]);
    }
  }
  return {
    name: "Attendance",
    columns: [
      { header: "Day", width: 14 },
      { header: "Date", width: 12 },
      { header: "Name", width: 24 },
      { header: "Organisation", width: 22 },
      { header: "Role", width: 18 },
      { header: "Arrived", width: 16 },
      { header: "Departed", width: 16 },
      { header: "Location(s)", width: 28, wrap: true },
      { header: "Activity notes", width: 40, wrap: true },
      { header: "Signed", width: 30 },
    ],
    rows,
  };
}

/** ONE ROW PER DOCUMENT ASKED FOR OR HANDED OVER — TK-003 form 7, the
 *  custody record: requested, received, returned or declared unavailable. */
export function evidenceLogSheet(x: ExportInput): Sheet {
  const checkDiscipline = checkDisciplineOf(x.entity);
  const rows = (x.evidenceItems ?? [])
    .filter((e) => e.originVisit === x.visit)
    .map((e) => [
      e.id,
      /* THE REPORT REFERENCE NUMBER, same gap and same fix as the Findings
         sheet's own "Report ref" column just above in this file — see that
         column's comment. Same evidenceRef()/disciplineFor() the UI itself
         calls, resolved through a linked check the same way useRefNumbers.ts
         does, not a second hand-rolled lookup. */
      evidenceRef(e, disciplineFor(e, checkDiscipline)),
      e.title,
      e.documentNo,
      e.revision,
      when(e.documentDate),
      when(e.requestedAt),
      e.requestedFrom,
      when(e.receivedAt),
      e.receivedFrom,
      e.receivedBy,
      e.medium ?? "",
      e.isOriginal ? "TPJV holds the original" : "Copy",
      when(e.returnedAt),
      e.returnedTo,
      e.unavailableAt ? "Declared unavailable" : "",
      e.unavailableReason,
      e.discipline ?? "",
      e.system ?? "",
      e.analysisAt ? "Analysed" : "",
      e.analysisNote,
      e.insufficientAt ? "Insufficient" : "",
      e.insufficientReason,
      e.complianceRating ? EVIDENCE_COMPLIANCE_LABEL[e.complianceRating] : "",
      sigCell(e.signature),
      e.notes,
    ]);
  return {
    name: "Evidence log",
    columns: [
      { header: "Item", width: 12 },
      { header: "Report ref", width: 14 },
      { header: "Title", width: 40, wrap: true },
      { header: "Document no.", width: 18 },
      { header: "Revision", width: 12 },
      { header: "Document date", width: 14 },
      { header: "Requested", width: 14 },
      { header: "Requested from", width: 20 },
      { header: "Received", width: 14 },
      { header: "Received from", width: 20 },
      { header: "Received by", width: 20 },
      { header: "Medium", width: 12 },
      { header: "Original or copy", width: 20 },
      { header: "Returned", width: 14 },
      { header: "Returned to", width: 18 },
      { header: "Unavailable", width: 16 },
      { header: "Reason", width: 30, wrap: true },
      { header: "Discipline", width: 18 },
      { header: "Asset system", width: 20 },
      { header: "Analysed", width: 12 },
      { header: "Analysis note", width: 30, wrap: true },
      { header: "Insufficient", width: 14 },
      { header: "Insufficient reason", width: 30, wrap: true },
      { header: "Compliance rating", width: 18 },
      { header: "Signed", width: 30 },
      { header: "Notes", width: 30, wrap: true },
    ],
    rows,
  };
}

/** ONE ROW PER PERSON PPE-CHECKED, across every occasion this visit opened. */
export function ppeSheet(x: ExportInput): Sheet {
  const checks = (x.ppeChecks ?? []).filter((c) => c.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const c of checks) {
    for (const e of c.people) {
      rows.push([
        c.id,
        c.date,
        c.location,
        c.purpose,
        e.name,
        e.organisation,
        e.role,
        ...PPE_ITEMS.map((k) => e.items[k]),
        e.notes,
        sigCell(e.signature),
      ]);
    }
    if (c.people.length === 0) {
      rows.push([c.id, c.date, c.location, c.purpose, "", "", "", "", "", "", "", ""]);
    }
  }
  return {
    name: "PPE checks",
    columns: [
      { header: "Check", width: 14 },
      { header: "Date", width: 12 },
      { header: "Location", width: 24 },
      { header: "Purpose", width: 24 },
      { header: "Name", width: 24 },
      { header: "Organisation", width: 20 },
      { header: "Role", width: 18 },
      ...PPE_ITEMS.map((k) => ({ header: PPE_ITEM_LABEL[k], width: 20 })),
      { header: "Notes", width: 30, wrap: true },
      { header: "Signed", width: 30 },
    ],
    rows,
  };
}

/** ONE ROW PER VISITOR, across every area logged this visit — Sarel: "where
 *  we went, purpose, who escorted us, who went from ACSA and TPJV." */
function hhmmOrBlank(t: number | null): string {
  return t === null ? "" : new Date(t).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function siteAccessSheet(x: ExportInput): Sheet {
  const logs = (x.siteAccessLogs ?? []).filter((l) => l.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const l of logs) {
    const start = hhmmOrBlank(l.openedAt);
    const end = hhmmOrBlank(l.endTime);
    for (const v of l.people) {
      rows.push([
        l.id, l.date, l.area, l.purpose, l.escortedBy, start, end, l.notes,
        v.name, v.side, v.organisation, sigCell(v.signature),
      ]);
    }
    if (l.people.length === 0) {
      rows.push([l.id, l.date, l.area, l.purpose, l.escortedBy, start, end, l.notes, "", "", "", ""]);
    }
  }
  return {
    name: "Site access",
    columns: [
      { header: "Log", width: 14 },
      { header: "Date", width: 12 },
      { header: "Area", width: 26 },
      { header: "Purpose", width: 26 },
      { header: "Escorted by", width: 20 },
      { header: "Start", width: 10 },
      { header: "End", width: 10 },
      { header: "Notes", width: 30 },
      { header: "Name", width: 24 },
      { header: "Side", width: 10 },
      { header: "Organisation", width: 20 },
      { header: "Signed", width: 30 },
    ],
    rows,
  };
}

/** ONE ROW PER ATTENDEE, across every toolbox talk this visit — TK-003 form 6. */
export function toolboxTalkSheet(x: ExportInput): Sheet {
  const talks = (x.toolboxTalks ?? []).filter((t) => t.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const t of talks) {
    for (const a of t.attendees) {
      rows.push([t.id, t.date, t.topic, t.facilitator, t.location, a.name, a.organisation, a.role, sigCell(a.signature)]);
    }
    if (t.attendees.length === 0) {
      rows.push([t.id, t.date, t.topic, t.facilitator, t.location, "", "", "", ""]);
    }
  }
  return {
    name: "Toolbox talks",
    columns: [
      { header: "Talk", width: 14 },
      { header: "Date", width: 12 },
      { header: "Topic", width: 26 },
      { header: "Facilitator", width: 20 },
      { header: "Location", width: 22 },
      { header: "Name", width: 24 },
      { header: "Organisation", width: 20 },
      { header: "Role", width: 18 },
      { header: "Signed", width: 30 },
    ],
    rows,
  };
}

/** ONE ROW PER ATTENDEE, across every attendance register this visit —
 *  replaces SiteDay.entries (see attendanceSheet above, kept for any day
 *  captured before 3 October 2026) as the live sign-in sheet. Same shape
 *  as toolboxTalkSheet, with phone/email in place of arrival/departure. */
export function attendanceRegisterSheet(x: ExportInput): Sheet {
  const registers = (x.attendanceRegisters ?? []).filter((r) => r.originVisit === x.visit);
  const rows: CellValue[][] = [];
  for (const r of registers) {
    const apologies = apologiesOf(r);
    for (const row of r.rows) {
      rows.push([
        r.id, r.date, r.time, r.purpose, r.location,
        row.name, row.organisation, row.role, row.phone, row.email,
        "Attended", sigCell(row.signature), "",
      ]);
    }
    /* Apologies get the SAME columns, not a second sheet — a reviewer
       working through who was invited reads one list, not two, and the
       Status column is what tells "signed" from "sent regrets" apart. No
       phone/email/signature: nothing here was captured for that. */
    for (const a of apologies) {
      rows.push([
        r.id, r.date, r.time, r.purpose, r.location,
        a.name, a.organisation, a.role, "", "",
        "Apology", "", a.reason,
      ]);
    }
    if (r.rows.length === 0 && apologies.length === 0) {
      rows.push([r.id, r.date, r.time, r.purpose, r.location, "", "", "", "", "", "", "", ""]);
    }
  }
  return {
    name: "Attendance register",
    columns: [
      { header: "Register", width: 14 },
      { header: "Date", width: 12 },
      { header: "Time", width: 10 },
      { header: "Purpose", width: 26 },
      { header: "Location", width: 22 },
      { header: "Name", width: 24 },
      { header: "Organisation", width: 20 },
      { header: "Role", width: 18 },
      { header: "Phone", width: 16 },
      { header: "Email", width: 24 },
      { header: "Status", width: 12 },
      { header: "Signed", width: 30 },
      { header: "Apology reason", width: 26 },
    ],
    rows,
  };
}

/** ONE ROW PER REPORT — TK-003 form 5, built against Annexure 1 of the OHS
 *  Act. Mitigating actions are flattened to a count rather than their own
 *  rows, the same choice findingsSheet/hazardsSheet make for their own
 *  actions lists — this sheet is the statutory record, not the action
 *  tracker. */
export function incidentSheet(x: ExportInput): Sheet {
  const reports = (x.incidentReports ?? []).filter((r) => r.originVisit === x.visit);
  return {
    name: "Incidents",
    columns: [
      { header: "Report", width: 14 },
      { header: "Type", width: 12 },
      { header: "Date", width: 12 },
      { header: "Time", width: 10 },
      { header: "Location", width: 24 },
      { header: "Affected person", width: 24 },
      { header: "Part of body", width: 16 },
      { header: "Effect", width: 18 },
      { header: "Exposure", width: 32, wrap: true },
      { header: "Comp. Commissioner notified", width: 18 },
      { header: "DoL notified", width: 18 },
      { header: "Investigator", width: 22 },
      { header: "Description", width: 36, wrap: true },
      { header: "Actions logged", width: 14 },
      { header: "Completed by", width: 30 },
      { header: "Competent person", width: 30 },
    ],
    rows: reports.map((r) => [
      r.id,
      r.isNearMiss ? "Near miss" : "Incident",
      r.date,
      r.time,
      r.location,
      r.affectedPersonName,
      r.bodyPartAffected ?? "",
      r.effect ?? "",
      r.exposure,
      r.reportedToCompensationCommissioner ? "Yes" : "No",
      r.reportedToDoL ? `Yes${r.doLReference.trim() ? ` (${r.doLReference.trim()})` : ""}` : "No",
      [r.investigatorName, r.investigatorDesignation].filter(Boolean).join(", "),
      r.description,
      r.actions.length,
      sigCell(r.completedSignature) || r.completedBy,
      sigCell(r.competentPersonSignature) || r.competentPersonName,
    ]),
  };
}

/* --------------------------------------------------------- asset systems */

/** ONE ROW PER ASSET SYSTEM — the rating ACSA actually publishes.
 *
 *  Every asset system at the site, not only the ones somebody assessed: a
 *  system that was never rated is the gap this sheet exists to make visible,
 *  and omitting it would report the gap as an absence of risk. `Rating agreed`
 *  is the column that decides whether the band means anything, because a
 *  severity and likelihood nobody tapped on the matrix is a suggestion.
 *
 *  The band and the strategy are DERIVED here as they are on screen, from the
 *  same bandFor()/BAND_META, so the workbook cannot come to disagree with the
 *  app about what C4 means. */
export function systemsSheet(x: ExportInput): Sheet {
  const seen = new Set<string>();
  const rows: CellValue[][] = [];
  for (const c of x.checks) {
    const system = c.system?.trim() || "No asset system recorded";
    const key = `${c.discipline}|${system}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = x.systems?.[key];
    const band = bandFor(a?.severity ?? null, a?.likelihood ?? null);
    const agreed = a?.ratingConfirmed === true;
    const checks = x.checks.filter(
      (k) => k.discipline === c.discipline && (k.system?.trim() || "No asset system recorded") === system
    );
    const rs = checks.map((k) => x.responses[k.id]);
    const findings = x.findings.filter((f) => f.discipline === c.discipline && f.system === system);
    rows.push([
      c.discipline,
      system,
      a?.severity ?? "",
      a?.likelihood ?? "",
      /* THE CELL, AND ONLY WHERE IT WAS AGREED. A code printed against an
         unconfirmed pair would read in a workbook exactly like one the group
         settled, which is the one thing ratingConfirmed exists to prevent. */
      agreed && band ? (cellCode(a!.severity, a!.likelihood) ?? "") : "",
      agreed && band ? BAND_META[band].label : band ? "SUGGESTED — not agreed" : "NOT RATED",
      agreed && band ? BAND_META[band].strategy : "",
      agreed ? "Yes" : "No",
      a?.ratingRationale ?? "",
      /* ONE ROW PER SYSTEM, SEVERAL HAZARDS UNDER IT — root causes/actions now
         live on each hazardous event (see PossibleEvent's own header), not
         pooled at the system level, so each line is prefixed with which event
         it belongs to rather than reading as one undifferentiated list.
         Migration leftovers nobody has filed onto a hazard yet (see
         SystemAssessment.unassignedRootCauses) are still counted here, marked
         as such, so nothing a device already captured goes missing from the
         export while it waits to be filed. */
      [
        ...(a?.events ?? []).flatMap((e: PossibleEvent) =>
          (e.rootCauses ?? []).map(
            (r: RootCauseNote) => `[${e.event}] ${r.note ? `${r.cause} — ${r.note}` : r.cause}`
          )
        ),
        ...(a?.unassignedRootCauses ?? []).map(
          (r: RootCauseNote) =>
            `[NOT YET FILED TO A HAZARD] ${r.note ? `${r.cause} — ${r.note}` : r.cause}`
        ),
      ].join("\n"),
      [
        ...(a?.events ?? []).flatMap((e: PossibleEvent) =>
          (e.actions ?? []).map(
            (m: MitigationAction) =>
              `[${e.event}] ${m.action} · ${m.owner || "NO OWNER"} · ${m.dueDate || "NO TARGET DATE"} · ${m.status}`
          )
        ),
        ...(a?.unassignedActions ?? []).map(
          (m: MitigationAction) =>
            `[NOT YET FILED TO A HAZARD] ${m.action} · ${m.owner || "NO OWNER"} · ${m.dueDate || "NO TARGET DATE"} · ${m.status}`
        ),
      ].join("\n"),
      (a?.events ?? [])
        .map((e: PossibleEvent) =>
          [e.event, e.likelihood, e.note].filter(Boolean).join(" · ")
        )
        .join("\n"),
      /* The evidence the band was agreed on, as counts. Not the band's
         derivation — nothing here computes it — but what a reader needs to
         argue with it. */
      checks.length,
      rs.filter((r) => r?.compliance === "C").length,
      rs.filter((r) => r?.compliance === "NC").length,
      rs.filter((r) => !r?.compliance).length,
      findings.length,
      x.prior.filter(
        (p) => p.discipline === c.discipline && mappingFor(p).systems.includes(system)
      ).length,
      a?.assessedBy ?? "",
      when(a?.assessedAt),
      a?.note ?? "",
      a?.directionOfRisk ?? "",
      /* NEVER a?.internalNote HERE. This sheet is the client-facing export —
         see the field's own doc comment in types.ts for why. */
    ]);
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])));

  return {
    name: "Asset systems",
    columns: [
      { header: "Discipline", width: 22 },
      { header: "Asset system", width: 32 },
      { header: "Severity", width: 20 },
      { header: "Likelihood", width: 22 },
      { header: "Cell", width: 8 },
      { header: "Rating", width: 26 },
      { header: "Treatment strategy (cl. 4.6)", width: 44, wrap: true },
      { header: "Rating agreed", width: 13 },
      { header: "Why that cell", width: 56, wrap: true },
      { header: "Root causes", width: 56, wrap: true },
      { header: "Mitigation actions", width: 70, wrap: true },
      { header: "Possible hazardous events", width: 56, wrap: true },
      { header: "Check-points", width: 13 },
      { header: "Compliant", width: 11 },
      { header: "Non-compliant", width: 14 },
      { header: "Not captured", width: 13 },
      { header: "Findings raised", width: 15 },
      { header: "2025 findings", width: 14 },
      { header: "Assessed by", width: 22 },
      { header: "Assessed on", width: 13 },
      { header: "Assessor's note", width: 60, wrap: true },
      { header: "Direction of risk", width: 56, wrap: true },
    ],
    rows,
  };
}

/* ------------------------------------------------------------------- summary */

export function summarySheet(x: ExportInput): Sheet {
  /* EVERY FINDING GETS A ROW TO COUNT AGAINST, whichever screen raised it —
   *  Sarel: "when a finding is raised, it should... get pulled through to
   *  the report for the discipline as a non-compliance," then, after
   *  confirming that already happens (findings have counted into this
   *  sheet's own "Findings raised" column for every discipline the
   *  register itself declares since this sheet existed): "I just want to
   *  make sure that the same logic is also working similar to the
   *  inspections tab" — i.e. not only for the Raise tab.
   *
   *  It already does: `fs` below reads `x.findings` with no regard for
   *  where a finding came from — the Raise tab (checkId null, adHoc true),
   *  a check answered Non-compliant on the Checks screen
   *  (raiseFindingFromCheck), or a walk item answered Non-compliant on the
   *  Inspection screen (raiseFindingFromAdhoc, store.ts's `addAdhoc`) all
   *  produce the same Finding shape and are counted identically here.
   *
   *  THE ONE GAP a careful look found: `disciplines` used to come ONLY from
   *  the register's own 324 check-points (`x.checks`), so a finding raised
   *  with no discipline attributed — "Not attributed" is offered on both
   *  the Raise tab and the Inspection screen's own discipline chips — had
   *  no row of its own to count against anywhere on this sheet, from
   *  EITHER screen equally. Now every discipline actually named on a
   *  finding gets a row even if the register's own check-points never use
   *  it, and anything raised with none at all gets one shared "Not
   *  attributed" row, so a finding is counted here exactly once,
   *  regardless of how specifically — or not — it was tagged. */
  const registerDisciplines = Array.from(new Set(x.checks.map((c) => c.discipline)));
  const findingDisciplines = Array.from(
    new Set(x.findings.map((f) => f.discipline?.trim()).filter((d): d is string => !!d))
  );
  const disciplines = Array.from(new Set([...registerDisciplines, ...findingDisciplines]));
  const hasUnattributed = x.findings.some((f) => !f.discipline?.trim());
  if (hasUnattributed) disciplines.push("Not attributed");
  const rows = disciplines.map((d) => {
    const cs = x.checks.filter((c) => c.discipline === d);
    const rs = cs.map((c) => x.responses[c.id]).filter(Boolean) as Response[];
    const count = (k: string) => rs.filter((r) => r.compliance === k).length;
    const fs =
      d === "Not attributed"
        ? x.findings.filter((f) => !f.discipline?.trim())
        : x.findings.filter((f) => f.discipline === d);
    const agreed = fs.filter((f) => f.ratingConfirmed);
    const inBand = (b: string) =>
      agreed.filter((f) => bandFor(f.severity, f.likelihood) === b).length;
    /* Hazards are counted separately from findings, never summed with them.
       One hazard can stand behind four findings, and adding the two together
       would double-count the same exposure. */
    /* A hazard spanning two disciplines counts in both — it is one
       exposure, and each lead has to see it. The Hazards total on this sheet
       therefore reads higher than the register's count by design. */
    const hs = (x.hazards ?? []).filter((h) => h.disciplines.includes(d));
    const hAgreed = hs.filter((h) => h.ratingConfirmed);
    /* ITS OWN COLUMN, never added to Check-points or to Complete. "312 of 324"
       must not become "313 of 324" because somebody recorded an observation —
       the denominator is ACSA's list and the numerator has to be answers to it.
       Shown alongside so both numbers are readable at once, which is the whole
       ask: what we were sent to look at, and what we found anyway. */
    const walk = (x.adhoc ?? []).filter((a) => a.discipline === d && externallyVisible(a));
    return [
      d,
      cs.length,
      rs.filter((r) => r.captured).length,
      count("C"),
      rs.filter((r) => r.compliance === "C" && r.evidencePending).length,
      count("NC"),
      count("N/A"),
      count("NV"),
      count("OBS"),
      fs.length,
      agreed.length,
      fs.length - agreed.length,
      inBand("Red"),
      inBand("Amber"),
      inBand("Green"),
      hs.length,
      hAgreed.length,
      hAgreed.filter((h) => bandFor(h.severity, h.likelihood) === "Red").length,
      walk.length,
    ];
  });

  return {
    name: "Summary",
    columns: [
      { header: "Discipline", width: 26 },
      { header: "Check-points", width: 13 },
      { header: "Complete", width: 10 },
      { header: "Compliant", width: 11 },
      /* A SUBSET OF THE COLUMN BEFORE IT, not a fifth answer — these rows are
         counted under Compliant as well. It is here because "how many RFIs
         does this discipline owe us" is the question the tag exists to
         answer, and per-discipline is how the requests get sent. */
      { header: "of which evidence pending", width: 24, wrap: true },
      { header: "Non-compliant", width: 14 },
      { header: "Not applicable", width: 14 },
      { header: "Not available", width: 13 },
      { header: "Observation", width: 13 },
      { header: "Findings raised", width: 15 },
      { header: "Rating agreed", width: 13 },
      { header: "Rating outstanding", width: 17 },
      { header: "Red", width: 8 },
      { header: "Amber", width: 8 },
      { header: "Green", width: 8 },
      { header: "Hazards", width: 9 },
      { header: "Hazard rating agreed", width: 19 },
      { header: "Hazards red", width: 12 },
      { header: "Seen on the walk (not in the 324)", width: 28 },
    ],
    rows,
  };
}

/* --------------------------------------------------------------------- notes */

/** A cover sheet, so nobody has to be told verbally what a blank cell means. */
export function aboutSheet(x: ExportInput): Sheet {
  /* Complete means every mode the register declares has been answered. Desk
     and site are reported alongside it, because "180 complete" without them
     hides whether the remainder is waiting on documents or on a walk. */
  const captured = Object.values(x.responses).filter((r) => r.captured).length;
  const deskDone = Object.values(x.responses).filter((r) => r.deskDoneAt).length;
  const fieldSeen = Object.values(x.responses).filter((r) => r.fieldDoneAt).length;
  const agreed = x.findings.filter((f) => f.ratingConfirmed).length;
  const verified = Object.values(x.verifications).filter((v) => v.outcome).length;
  return {
    name: "About this export",
    columns: [
      { header: "", width: 30 },
      { header: "", width: 96, wrap: true },
    ],
    rows: [
      ["Produced by", "Squawk — asset assurance capture, Thabile-Pridin JV"],
      ["Entity", `${entityOf(x.entity).name} (${x.entity})`],
      ["Visit", visitLabel(x.visit)],
      ["Exported", new Date()],
      ["", ""],
      ["Check-points in scope", x.checks.length],
      ["Complete (all declared modes answered)", captured],
      ["Desk done", deskDone],
      ["Site seen", fieldSeen],
      ["Findings raised", x.findings.length],
      ["Ratings agreed by the team", agreed],
      ["Ratings still only suggested", x.findings.length - agreed],
      ["Hazards on the register", (x.hazards ?? []).length],
      [
        "Findings not yet consolidated",
        x.findings.filter(
          (f) => !(x.hazards ?? []).some((h) => h.findingIds.includes(f.id))
        ).length,
      ],
      ["2025 findings verified", `${verified} of ${x.prior.length}`],
      [
        "Seen on the walk (NOT part of the check-points in scope)",
        (x.adhoc ?? []).filter(externallyVisible).length,
      ],
      ["", ""],
      [
        "A blank status",
        "means the check-point has not been captured. It does not mean compliant.",
      ],
      [
        "Seen on the walk",
        "Things the audit team found on site that the check-list does not cover. They are on their own sheet and in their own count, and they are DELIBERATELY excluded from Check-points in scope and from Complete: the completion figure is answers to ACSA's list, and an observation nobody asked for must not move it. Their identifiers begin WALK- and can never be confused with a check-point. Where several of them fall in one discipline, that is worth reading as evidence about the check-list rather than about the airport.",
      ],
      [
        "Suggested vs agreed ratings",
        "An issue button in the tool carries a suggested severity and likelihood. That suggestion is NOT a rating. The severity, likelihood, cell, band and strategy columns are filled only where the audit team agreed the cell together; anything still only suggested appears in its own column and is marked as such in Rating state.",
      ],
      [
        "Findings and hazards",
        "A finding is what was observed — a missing record, a worn coupler. A hazard is the event the failed control was protecting against, and that is what carries a severity. One hazard can stand behind several findings, so the two counts are reported separately and must never be added together.",
      ],
      [
        "The ACSA ERM columns on the Hazards sheet",
        "ACSA's enterprise risk matrix, J050 001FW Combined Assurance Framework cl. 9.2.2. It is a SECOND instrument, not a variant of B170 001M: consequence 5 (Catastrophic) to 1 (Minor) — running the opposite direction to B170's A to E — by likelihood 1 to 5 as a probability band, giving priority I, II or III. Clause 9.1.2: risks rated I and II as a minimum enter the Combined Assurance Coverage Plan, which is the column that says so. Laid over B170 001M the two disagree on five cells (1B, 2A, 3B, 4C, 5D). That is not an error in either: they measure different things, and it is why the Compliance Check-list Template — which cites B170 001M in its header but prints this grid — should be read carefully. Nothing in this workbook derives one rating from the other; where the ERM likelihood was carried across from B170 rather than agreed on its own terms, the rating state column says so.",
      ],
      [
        "The risk matrix",
        "ACSA B170 001M: severity A–E by likelihood 1–5, written likelihood-first (3A), banded Red / Amber / Green. Clause 4.6 states that no other format is accepted by the SACAA Director of Civil Aviation.",
      ],
      [
        "Where ACSA states no threshold",
        'The "ACSA states" column reads "ACSA states no threshold" where ACSA\'s own documents set no interval, limit or acceptance value. That absence is an audit point in itself, not an omission from this export.',
      ],
      [
        "Citation confidence",
        'Where the external basis is marked "cited at document level", the instrument applies but the clause was not confirmed. Do not quote a clause number from those rows.',
      ],
      [
        "Movement",
        'The Movement column compares this visit\'s band against the March 2025 rating, treating Red as Unacceptable, Amber as Tolerable and Green as Acceptable. ACSA has not stated that equivalence; it is ours, and it is the only way the two visits can be compared. Say so if you disagree.',
      ],
      [
        "Coverage guard",
        "On the Closure sheet, a prior finding marked NOT COVERED THIS VISIT has no check-point in the current scope covering its asset system, so its closure cannot be evidenced against this visit's work.",
      ],
    ],
  };
}

/** Everything, in one workbook. */
export function fullWorkbook(x: ExportInput): Sheet[] {
  return [
    aboutSheet(x),
    summarySheet(x),
    registerSheet(x),
    /* Before the findings, deliberately: the asset system is the unit ACSA
       reports, and a reader opening the workbook should meet the ratings before
       the evidence they were agreed on. */
    systemsSheet(x),
    findingsSheet(x),
    hazardsSheet(x),
    closureSheet(x),
    walkSheet(x),
    evidenceRequestSheet(x),
    isfSheet(x),
    interviewsSheet(x),
    attendanceSheet(x),
    attendanceRegisterSheet(x),
    ppeSheet(x),
    siteAccessSheet(x),
    toolboxTalkSheet(x),
    incidentSheet(x),
    evidenceLogSheet(x),
    photographsSheet(x),
  ];
}

export function exportFilename(
  entityCode: string,
  visitId: string,
  kind: string,
  ext = "xlsx"
): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(
    d.getDate()
  ).padStart(2, "0")}`;
  return `${entityCode}_${visitId}_${kind}_${stamp}.${ext}`;
}
