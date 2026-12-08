/** The rules behind a submission-ready report, kept pure (no React, no store) so
 *  they can be tested under plain node and used by the report, the readiness
 *  step and the export alike (Sarel, 5 Dec 2026, "submission-ready TPJV report").
 *
 *  Nothing here assigns an assessment. It counts and describes what an auditor
 *  has recorded, and says plainly where nothing has been recorded yet. */

import { LONG_NOTE_CHARS, hasSightedObservation } from "./interviewClaim";
import type { Finding } from "./types";
import { priorityFor, findingTypeFor } from "./reviewRisk";
import { TIMELINES } from "./riskVocab";

/* ---------------------------------------------------------------- status & file name */

export type ReportStatus = "Interim" | "Final";

/** Final needs the authorised approval. Anything else is Interim, however
 *  complete the fields look and however often it is downloaded. */
export function statusFor(approval: { approvedBy?: string | null; approvedAt?: string | null } | null | undefined): ReportStatus {
  return approval?.approvedBy?.trim() && approval?.approvedAt?.trim() ? "Final" : "Interim";
}

export function statusLabel(status: ReportStatus): string {
  return status === "Final" ? "Final" : "For review";
}

/** A file-name part: letters, digits and single hyphens only. */
export function slug(text: string): string {
  return (
    text
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "Report"
  );
}

export interface FilenameParts {
  airportShort: string;
  discipline: string;
  status: ReportStatus;
  /** The recorded issue date, YYYY-MM-DD. Never today's date by default. */
  issueDate: string;
  /** From document control. */
  revision: number;
  /** The full version, with the compliant notes included. */
  withCompliant?: boolean;
}

/** TPJV_[Airport]_[Discipline]_Asset-Assurance_[Status]_[IssueDate]_R[Revision].pdf */
export function controlledFilename(p: FilenameParts): string {
  const rev = String(Math.max(0, Math.floor(p.revision))).padStart(2, "0");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(p.issueDate) ? p.issueDate : "Undated";
  return `TPJV_${slug(p.airportShort)}_${slug(p.discipline)}_Asset-Assurance_${p.status === "Final" ? "Final" : "Review"}${p.withCompliant ? "_Full" : ""}_${date}_R${rev}.pdf`;
}

/* ---------------------------------------------------------------- revisions */

export interface IssuedRevision {
  revision: number;
  status: ReportStatus;
  issueDate: string;
  filename: string;
  /** The exact text/data that was issued, frozen. */
  snapshot: string;
}

/** A Final issue is approved by a named person who is not the preparer. */
export function approverIsIndependent(approver: string | null | undefined, preparer: string | null | undefined): boolean {
  const a = (approver ?? "").trim().toLowerCase();
  return a.length > 1 && a !== (preparer ?? "").trim().toLowerCase();
}

/** Issue a revision. An issued revision is never overwritten: issuing again with
 *  different content makes the next revision; issuing identical content again
 *  returns the revision already on record, filename and content unchanged. */
export function issueRevision(
  register: readonly IssuedRevision[],
  next: { status: ReportStatus; issueDate: string; snapshot: string; airportShort: string; discipline: string; withCompliant?: boolean }
): { register: IssuedRevision[]; issued: IssuedRevision; reused: boolean } {
  const same = register.find((r) => r.status === next.status && r.snapshot === next.snapshot);
  if (same) return { register: [...register], issued: same, reused: true };
  const revision = register.reduce((m, r) => Math.max(m, r.revision), 0) + 1;
  const issued: IssuedRevision = {
    revision,
    status: next.status,
    issueDate: next.issueDate,
    snapshot: next.snapshot,
    filename: controlledFilename({ airportShort: next.airportShort, discipline: next.discipline, status: next.status, issueDate: next.issueDate, revision, withCompliant: next.withCompliant }),
  };
  return { register: [...register.map((r) => ({ ...r })), issued], issued, reused: false };
}

/* ---------------------------------------------------------------- classification */

export type ReportClass = "Confirmed non-compliance" | "Observation" | "Verification pending" | "Compliant";

/** What the report calls a finding. Missing evidence is "Verification pending",
 *  never a technical non-compliance on its own. */
export function classOf(f: Pick<Finding, "findingType">): ReportClass {
  switch (findingTypeFor(f)) {
    case "needs-evidence":
      return "Verification pending";
    case "observation":
      return "Observation";
    case "compliant":
      return "Compliant";
    default:
      return "Confirmed non-compliance";
  }
}

/** The same record counted three ways, each finding exactly once. */
export function classCounts(findings: readonly Pick<Finding, "findingType">[]) {
  const c = { nonCompliance: 0, observation: 0, pending: 0 };
  for (const f of findings) {
    const k = classOf(f);
    if (k === "Confirmed non-compliance") c.nonCompliance++;
    else if (k === "Observation") c.observation++;
    else if (k === "Verification pending") c.pending++;
  }
  return c;
}

/** An observation that records two documents or sources disagreeing. Reported to
 *  ACSA as a document conflict, apart from confirmed non-compliances and from
 *  rows that only wait for evidence. */
export function isDocumentConflict(f: Pick<Finding, "findingType" | "title" | "description">): boolean {
  return findingTypeFor(f) === "observation" && /\b(conflict(?:s|ing)?|inconsisten\w*|contradict\w*|do(?:es)? not (?:match|agree))\b/i.test(`${f.title ?? ""} ${f.description ?? ""}`);
}

/** The pending rows counted two ways: requests for a record that has not been
 *  supplied, and rows where the auditor still has to verify something on site. */
export function pendingBreakdown(findings: readonly Pick<Finding, "findingType" | "title" | "description">[]) {
  let evidenceRequests = 0;
  let verificationRows = 0;
  for (const f of findings) {
    if (classOf(f) !== "Verification pending") continue;
    if (/\b(provide|supply|submit|request(?:ed)?|records?|evidence of|copy of|certificate|register|report|log)\b/i.test(`${f.title ?? ""} ${f.description ?? ""}`)) evidenceRequests++;
    else verificationRows++;
  }
  return { evidenceRequests, verificationRows };
}

/* ---------------------------------------------------------------- honest counts */

export interface Assessment {
  total: number;
  riskRated: number;
  riskNotRated: number;
  timeframeSet: number;
  timeframeNotSet: number;
  immediate: number;
}

export function assessment(findings: readonly Pick<Finding, "severity" | "likelihood" | "timeline">[]): Assessment {
  let riskRated = 0;
  let timeframeSet = 0;
  let immediate = 0;
  for (const f of findings) {
    if (priorityFor(f)) riskRated++;
    if (f.timeline && TIMELINES.includes(f.timeline)) {
      timeframeSet++;
      if (f.timeline === "Immediate") immediate++;
    }
  }
  return {
    total: findings.length,
    riskRated,
    riskNotRated: findings.length - riskRated,
    timeframeSet,
    timeframeNotSet: findings.length - timeframeSet,
    immediate,
  };
}

/** The one sentence about urgency. "Not assessed" is never printed as "none". */
export function urgencyStatement(a: Assessment, safetyOrCritical = 0): string {
  const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (a.total === 0) return "No findings recorded.";
  if (a.timeframeNotSet > 0) {
    const head = `Urgency assessment incomplete — ${s(a.timeframeNotSet, "finding")} awaiting assessment`;
    const known = a.immediate + safetyOrCritical > 0 ? `; ${a.immediate} immediate and ${safetyOrCritical} safety or critical already identified` : "";
    return `${head}${known}.`;
  }
  if (a.immediate + safetyOrCritical === 0) return "Assessment complete. No immediate items were identified.";
  return `${a.immediate} immediate and ${safetyOrCritical} safety or critical item${safetyOrCritical === 1 ? "" : "s"} identified.`;
}

/** A finding counted once per category, even when it carries several. The sum of
 *  the counts can exceed the number of findings. */
export function countByCategory(findings: readonly { id?: string; cats?: readonly string[] }[]) {
  const counts = new Map<string, number>();
  let categorised = 0;
  for (const f of findings) {
    const uniq = Array.from(new Set(f.cats ?? []));
    if (uniq.length) categorised++;
    for (const c of uniq) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return { counts, categorised, sum: Array.from(counts.values()).reduce((a, b) => a + b, 0) };
}

/* ---------------------------------------------------------------- action plan column */

const EMPTY_PLAN = /^\s*(|[—–-]+|not yet planned|n\/?a|none|tbc|tbd)\s*\.?\s*$/i;

export function hasRealPlan(plan: string | null | undefined): boolean {
  return !EMPTY_PLAN.test(plan ?? "");
}

/** Whether an inline Action plan column earns its place, and how wide. Never
 *  more than 15% of the table. */
export function actionPlanColumn(findings: readonly Pick<Finding, "actionPlan">[]): { show: boolean; widthPct: number } {
  const show = findings.some((f) => hasRealPlan(f.actionPlan));
  return { show, widthPct: show ? 15 : 0 };
}

/* ---------------------------------------------------------------- photos */

/** Effective pixels per inch of an image printed at a given width. */
export function effectiveDpi(sourcePx: number, printedWidthMm: number): number {
  if (!(sourcePx > 0) || !(printedWidthMm > 0)) return 0;
  return Math.round(sourcePx / (printedWidthMm / 25.4));
}

export type PhotoQuality = "good" | "acceptable" | "low";

/** Target is about 200 to 300 ppi. Below 150 is flagged. Never "fixed" by upscaling. */
export function photoQuality(dpi: number): PhotoQuality {
  if (dpi >= 200) return "good";
  if (dpi >= 150) return "acceptable";
  return "low";
}

/** The original upload, not the interface thumbnail. */
export function pickPhotoSource(a: { dataUrl?: string | null; thumbDataUrl?: string | null }): { src: string; original: boolean } | null {
  if (a.dataUrl) return { src: a.dataUrl, original: true };
  if (a.thumbDataUrl) return { src: a.thumbDataUrl, original: false };
  return null;
}

/* ---------------------------------------------------------------- AI proposals */

export interface TextProposal {
  original: string;
  proposed: string;
  status: "proposed" | "approved" | "rejected";
  history: { at: string; by: string; action: "proposed" | "approved" | "rejected" }[];
}

export function propose(original: string, proposed: string, at: string, by: string): TextProposal {
  return { original, proposed, status: "proposed", history: [{ at, by, action: "proposed" }] };
}

export function decide(p: TextProposal, action: "approved" | "rejected", at: string, by: string): TextProposal {
  if (!by.trim()) return p;
  return { ...p, status: action, history: [...p.history, { at, by, action }] };
}

/** The text the report prints. A proposal changes nothing until a person approves it. */
export function reportTextFor(p: TextProposal): string {
  return p.status === "approved" ? p.proposed : p.original;
}

/* ---------------------------------------------------------------- readiness */

export interface ReadinessIssue {
  level: "blocker" | "warning";
  code: string;
  message: string;
  /** Record to open, where there is one. */
  findingId?: string;
}

export interface ReadinessInput {
  airportName: string | null;
  disciplineName: string | null;
  auditPeriod: string | null;
  issueDate: string | null;
  preparedBy: string | null;
  findings: readonly Pick<Finding, "id" | "findingType" | "severity" | "likelihood" | "timeline" | "title" | "description" | "rootCauseConfirmed" | "rootCauseCategories">[];
  /** Photos whose source is only a thumbnail, or too small for print. */
  lowPhotoCount?: number;
  previousNotVerified?: number;
}

const PLACEHOLDER = /\b(tbc|tbd|todo|xxx|lorem|\[\s*insert|placeholder)\b|\?\?\?|\[\s*(?:\u2026|\.\.\.)\s*\]|\(\s*see\s*\)/i;

const normText = (t: string | null | undefined) => (t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Evidence requests that ask for the very same thing (same title, document
 *  number, revision, system and person asked) are one request: listed once. */
export function dedupeEvidence<T extends { title?: string | null; documentNo?: string | null; revision?: string | null; system?: string | null; requestedFrom?: string | null }>(items: readonly T[]): T[] {
  // The system is deliberately not part of the key: the same document asked
  // for under "General" and under a specific system is one request. The entry
  // with the specific system is kept, in the position of the first one.
  const generic = (e: T) => !normText(e.system) || normText(e.system) === "general";
  const at = new Map<string, number>();
  const out: T[] = [];
  for (const e of items) {
    if (!normText(e.title)) { out.push(e); continue; }
    const k = [e.title, e.documentNo, e.revision, e.requestedFrom].map(normText).join("|");
    const i = at.get(k);
    if (i === undefined) { at.set(k, out.length); out.push(e); }
    else if (generic(out[i]) && !generic(e)) out[i] = e;
  }
  return out;
}

/** Two findings that carry the same asset system and the same words. They are
 *  not removed (that is the reviewer's call); they are flagged. */
export function duplicateFindingIds(findings: readonly (Pick<Finding, "id" | "title" | "description"> & { system?: string | null })[]): string[] {
  const seen = new Set<string>();
  const dup: string[] = [];
  for (const f of findings) {
    const body = normText(`${f.title ?? ""} ${f.description ?? ""}`);
    if (body.length < 25) continue;
    const k = `${normText(f.system)}|${body}`;
    if (seen.has(k)) dup.push(f.id);
    else seen.add(k);
  }
  return dup;
}

/** The same paragraph or sentence of 40+ characters appearing twice in one finding. */
export function hasRepeatedText(text: string): boolean {
  const parts = text.split(/(?<=[.!?])\s+|\n+/).map((x) => x.replace(/\s+/g, " ").trim().toLowerCase()).filter((x) => x.length >= 40);
  return new Set(parts).size < parts.length;
}

/** Hard blockers stop an export being issued at all. Warnings are disclosed in
 *  the report and must be acknowledged for a Final issue, but never block an
 *  Interim one. */
export function readiness(i: ReadinessInput, mode: "Interim" | "Final" = "Interim"): ReadinessIssue[] {
  const out: ReadinessIssue[] = [];
  /* Identification the report cannot be read without blocks an export. The issue
     date and the preparer block a Final issue; an Interim export discloses them. */
  const need = (v: string | null, code: string, message: string, level: "blocker" | "warning" = "blocker") => {
    if (!v?.trim()) out.push({ level, code, message });
  };
  need(i.airportName, "airport", "The airport's full name is not recorded.");
  need(i.disciplineName, "discipline", "The discipline's display name is not recorded.");
  need(i.auditPeriod, "period", "The audit period is not recorded.");
  const finalOnly = mode === "Final" ? "blocker" : "warning";
  need(i.issueDate, "issue-date", "The report issue date is not recorded.", finalOnly);
  need(i.preparedBy, "prepared-by", "Who prepared the report is not recorded.", finalOnly);

  const a = assessment(i.findings);
  if (a.riskNotRated > 0) out.push({ level: "warning", code: "risk", message: `${a.riskNotRated} of ${a.total} findings have no severity and likelihood yet.` });
  if (a.timeframeNotSet > 0) out.push({ level: "warning", code: "timeframe", message: `${a.timeframeNotSet} of ${a.total} findings have no action timeframe yet.` });

  const dupIds = new Set(duplicateFindingIds(i.findings));
  for (const f of i.findings) {
    const text = `${f.title ?? ""} ${f.description ?? ""}`;
    if (PLACEHOLDER.test(text)) out.push({ level: "blocker", code: "placeholder", message: "A finding still contains draft placeholder text.", findingId: f.id });
    if ((f.description ?? "").trim().length > LONG_NOTE_CHARS) out.push({ level: "warning", code: "long-note", message: `A finding's note is over ${LONG_NOTE_CHARS} characters: shorten it to the condition, location, extent and what is outstanding.`, findingId: f.id });
    const body = `${f.title ?? ""} ${f.description ?? ""}`.trim();
    if ((body.match(/\(/g) ?? []).length > (body.match(/\)/g) ?? []).length) out.push({ level: "warning", code: "cut-text", message: "A finding's text is cut off mid-sentence (an open bracket is never closed): complete or re-run AI cleanup.", findingId: f.id });
    if (findingTypeFor(f) === "non-compliance" && /\b(in serviceable condition|no defects?|is compliant|fully compliant|meets the requirement)\b/i.test(body) && !/\b(not|no longer|cannot|fails?)\s+(serviceable|compliant|meet)/i.test(body)) out.push({ level: "warning", code: "nc-reads-compliant", message: "A non-compliance whose text describes a conforming asset: check its type (Compliant or Observation?).", findingId: f.id });
    if (findingTypeFor(f) === "needs-evidence" && hasSightedObservation(body)) out.push({ level: "warning", code: "sighting-needs-evidence", message: "A Requires-evidence finding also records something sighted: split it, or type it as an Observation.", findingId: f.id });
    if (dupIds.has(f.id)) out.push({ level: "warning", code: "duplicate-finding", message: "Another finding has the same asset system and wording: merge or remove one.", findingId: f.id });
    if (hasRepeatedText(`${f.description ?? ""}`)) out.push({ level: "warning", code: "repeated", message: "A finding repeats the same sentence or paragraph.", findingId: f.id });
    else if (f.description && /[A-Za-z,]$/.test(f.description.trim()) && f.description.trim().length > 60 && !/[.!?)"'”]$/.test(f.description.trim()))
      out.push({ level: "warning", code: "unfinished", message: "A finding's text ends without a full stop and may be unfinished.", findingId: f.id });
    if ((f.rootCauseCategories ?? []).length > 0 && f.rootCauseConfirmed === undefined)
      out.push({ level: "warning", code: "root-cause-state", message: "A possible root cause has no confirmation state recorded.", findingId: f.id });
  }
  if ((i.lowPhotoCount ?? 0) > 0) out.push({ level: "warning", code: "photos", message: `${i.lowPhotoCount} photograph(s) are only available at low resolution.` });
  if ((i.previousNotVerified ?? 0) > 0) out.push({ level: "warning", code: "previous", message: `${i.previousNotVerified} previous finding(s) are awaiting verification.` });
  return out;
}

/** A Final issue needs the approval and every warning acknowledged; an Interim
 *  export needs no blockers. A warning acknowledgement never replaces the approval. */
export function canExport(
  issues: readonly ReadinessIssue[],
  mode: "Interim" | "Final",
  o: { approved: boolean; warningsAcknowledged: boolean }
): { ok: boolean; reason?: string } {
  if (issues.some((x) => x.level === "blocker")) return { ok: false, reason: "Resolve the blocking items first." };
  if (mode === "Final") {
    if (!o.approved) return { ok: false, reason: "A Final issue needs the authorised reviewer's approval." };
    if (issues.some((x) => x.level === "warning") && !o.warningsAcknowledged) return { ok: false, reason: "Accept the open limitations first." };
  }
  return { ok: true };
}
