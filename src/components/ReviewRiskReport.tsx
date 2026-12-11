"use client";

/** THE ROOT-CAUSE REPORT — a printable, one-discipline PDF generated from
 *  the Review page's "Risk & root cause" (Triage) tab. Sarel: "Scope out and
 *  build for me reports for all the information that we captured. Similar
 *  type of information as what we have in the review root cause page that
 *  would make it look professional. Take some guidance from the PDF reports
 *  I've shared with you... generate a report based on the discipline
 *  that's selected in the filters."
 *
 *  THE PDFS HE SHARED are ACSA's own "Asset Assurance and Compliance Audit"
 *  reports — a dark purple header band, a KPI strip, and clean tables with a
 *  repeating header row. Those reports are built from the asset-system-level
 *  hazard/rating data (HIRA/Asset Assurance), a different data model this
 *  report deliberately does NOT reach into — "similar type of information as
 *  what we have in the review root cause page" scopes this to exactly what
 *  that page already shows: Finding records, their root cause, impact,
 *  timeline and evidence. The visual language (the purple band, the KPI
 *  cards, the clean repeating-header tables) is borrowed; the data is this
 *  page's own.
 *
 *  SECOND PASS — Sarel, after seeing the first version: "have a section
 *  that lists the evidence that's requested, then list of specifically the
 *  quick wins or immediate action items, and then full list of all
 *  findings, information, photos. Add an option to add action and
 *  improvement plan for any row in the root cause table... Add this to the
 *  report in a new category." Four changes from the first pass:
 *    1. An "Evidence requested" section, scoped to this discipline the same
 *       way EvidenceReviewView.tsx's own disciplineFor() scopes the real
 *       Evidence tab.
 *    2. A "Quick wins — immediate action items" section: Timeline ===
 *       "Immediate" pulled out on its own, not left as one row of a
 *       distribution table — the "send this as a separate list" item from
 *       the workflow deck this session also built.
 *    3. The findings table now shows actual photographs (thumbDataUrl —
 *       already a small, pre-rendered preview, see Attachment's own doc
 *       comment in types.ts — not a live blob read, so no per-photo hook or
 *       object-URL lifecycle is needed here), not just a count.
 *    4. A new "Action & improvement plan" category: every finding that
 *       carries one (Finding.actionPlan, src/components/ReviewRiskTable.tsx's
 *       own ActionPlanCell / ReviewRiskPanel's own textarea), separately
 *       from the findings list above it — the airport's own forward plan,
 *       not mixed into the audit's record of what was found.
 *
 *  NO PDF LIBRARY. This app has no server-side rendering pipeline and no
 *  headless-browser infrastructure (see src/lib/exports.ts for the same
 *  reasoning applied to the Excel exports — everything here is local-first,
 *  generated in the browser). The browser's own Print to PDF does the actual
 *  PDF generation; this component only has to look right on paper. Every
 *  list here is a plain HTML <table> specifically because browsers repeat a
 *  <thead> on every printed page automatically — the same "continued"
 *  header behaviour the sample PDFs have, with no custom paged-media code
 *  to get it.
 *
 *  PRINT COLOURS ARE FIXED HEX, not this app's own CSS theme variables — a
 *  report printed from a dark-mode session must not print dark-mode, so it
 *  does not read the app's theme tokens at all. */

import { Fragment, useMemo, useState } from "react";
import { fullPhotoBlob, useRecordImage } from "@/lib/recordimage";
import { useStore } from "@/lib/store";
import { entity as entityOf } from "@/lib/programme";
import { checksAt } from "@/lib/register";
import { countByMultiSelect, findingTypeFor } from "@/lib/reviewRisk";
import { abridgeNote, dedupeLeadNote, sightingSentence, isInterviewClaim, isWalkHeading, stripRepeatedTail } from "@/lib/interviewClaim";
import { priorBreakdown } from "@/lib/priorBreakdown";
import { assessment, urgencyStatement, statusLabel, statusFor, classOf, effectiveDpi, photoQuality, dedupeEvidence } from "@/lib/reportModel";
import { priorityFor } from "@/lib/reviewRisk";
import { ROOT_CAUSES, LEGACY_ROOT_CAUSES, IMPACT_AREAS, TIMELINES } from "@/lib/riskVocab";
import { EVIDENCE_COMPLIANCE_LABEL, TRACKING_LABEL, disciplineFor, trackingStage } from "@/lib/evidence";
import { evidenceRef, findingRef } from "@/lib/refNumbers";
import { FOOTER_BUILD, reportRunningHead } from "@/lib/reportIdentity";
import { evidenceDisciplineOf } from "@/lib/useRefNumbers";
import { PENDING_PLACEHOLDER, briefOf, checkRefOf, cleanSpeech, reportFindingText, scrubCodes, stripPlaceholders } from "@/lib/reportText";
import type { Attachment, EvidenceItem, Finding, Response } from "@/lib/types";
import { localDate } from "@/lib/attendance";

const PURPLE = "#2D1956";
const PURPLE_SOFT = "#EFEAF8";
const AMBER_SOFT = "#FFF4E8";
const INK = "#1F1B2E";
const INK_SOFT = "#5B5570";
const LINE = "#DEDAEA";
const TIMELINE_COLOR: Record<string, string> = {
  Immediate: "#B23A1C",
  "Before next audit": "#92650E",
  "Long term": "#2F6F4E",
};

/** Same three-source consolidation ReviewRiskTable's own Finding column
 *  uses — the audit check's own desk note, the finding itself, and what the
 *  evidence review found — so the report never says something different
 *  from the screen it was generated off. */
/** Evidence feedback for the report: the auditor's compliance rating of the
 *  document plus whatever was recorded about it (analysis note, why it was
 *  insufficient, or why it could not be produced). "Awaiting feedback" when
 *  nothing has been recorded yet, so a blank is never read as "no issues". */
function evidenceFeedback(e: EvidenceItem): string {
  const parts: string[] = [];
  if (e.complianceRating) parts.push(EVIDENCE_COMPLIANCE_LABEL[e.complianceRating]);
  if (e.analysisNote?.trim()) parts.push(e.analysisNote.trim());
  if (e.insufficientAt && e.insufficientReason?.trim()) parts.push(`Insufficient: ${e.insufficientReason.trim()}`);
  if (e.unavailableAt && e.unavailableReason?.trim()) parts.push(`Not available: ${e.unavailableReason.trim()}`);
  return parts.length ? parts.join(" — ") : "Awaiting feedback";
}

/** What a finding's text reads in the report: the audit check's desk note, the
 *  finding itself (speech fillers and glitches cleaned, a bare audit-check
 *  question replaced by a "to be confirmed" line), then what the evidence
 *  review found. See src/lib/reportText.ts for the rules. */
type RequirementOf = (checkId: string | null | undefined) => string | undefined;
type CheckOf = (checkId: string) => { question: string | null; requirement: string } | undefined;

function findingParts(f: Finding, responses: Record<string, Response>, requirementOf: RequirementOf): { lead: string; note: string } {
  const r = f.checkId ? responses[f.checkId] : undefined;
  const lead: string[] = [];
  const note: string[] = [];
  if (r?.observation) lead.push(cleanSpeech(r.observation));
  /* "Seen on the walk" is only a label: the comment is the finding. */
  const walkLabelled = isWalkHeading(f.title) && !!f.description?.trim();
  const main = reportFindingText(walkLabelled ? { ...f, title: f.description } : f, requirementOf(f.checkId));
  /* The "[Defect assessment pending]" stand-in is only for a finding with nothing else to say. */
  if (main.text !== PENDING_PLACEHOLDER || lead.length === 0) lead.push(main.text);
  /* The detailed note is its own paragraph under the heading, never folded into
     the heading's line (Sarel, 1 Dec 2026: "the detailed note should be in the
     findings column and the report, not just the issue heading"). */
  if (!walkLabelled && f.description && f.title && f.description !== f.title && !main.flags.includes("question-only")) note.push(cleanSpeech(f.description));
  if (r?.evidenceProves) note.push(cleanSpeech(r.evidenceProves));
  const clean = (a: string[]) => stripPlaceholders(scrubCodes(a.filter(Boolean).join(" \u2014 ")));
  const n = clean(note);
  /* The heading and the note can carry the same evidence request, the first cut off mid-sentence. */
  const d = dedupeLeadNote(stripRepeatedTail(clean(lead), n), n);
  return d.lead || d.note ? { lead: abridgeNote(d.lead), note: abridgeNote(d.note) } : { lead: PENDING_PLACEHOLDER, note: "" };
}

function findingText(f: Finding, responses: Record<string, Response>, requirementOf: RequirementOf): string {
  const { lead, note } = findingParts(f, responses, requirementOf);
  return [lead, note].filter(Boolean).join(" \u2014 ") || PENDING_PLACEHOLDER;
}

/** The Finding cell. Linked to an audit check: the requirement (muted, upper)
 *  then the defect observed (standard, lower). Not linked (captured at
 *  discipline / asset-system level): the finding text alone, no empty
 *  requirement block. Never a check reference code, only readable words. */
function FindingCell({ f, responses, requirementOf, checkOf }: { f: Finding; responses: Record<string, Response>; requirementOf: RequirementOf; checkOf?: CheckOf }) {
  const req = f.checkId ? requirementOf(f.checkId)?.trim() : undefined;
  const { lead, note } = findingParts(f, responses, requirementOf);
  const body = (
    <>
      <span style={{ fontWeight: 600 }}>{lead}</span>
      {note && <div data-testid="report-finding-note" style={{ marginTop: 2 }}>{note}</div>}
    </>
  );
  if (!req) return <>{body}</>;
  const label = { fontWeight: 700, letterSpacing: "0.04em" } as const;
  const chk = f.checkId ? checkOf?.(f.checkId) : undefined;
  const ref = checkRefOf(f.checkId);
  const question = chk?.question?.trim();
  return (
    <>
      <div style={{ fontSize: 9, lineHeight: 1.35, color: INK_SOFT, marginBottom: 4 }}>
        <span style={label}>AUDIT CHECK{ref ? ` ${ref}` : ""} &mdash; REQUIREMENT:</span> {req}
        {question && question !== req && (
          <div style={{ marginTop: 2 }}>
            <span style={label}>AUDIT QUESTION:</span> {question}
          </div>
        )}
      </div>
      <div>
        <span style={{ ...label, fontSize: 9, color: INK_SOFT }}>{isInterviewClaim(lead) ? "INTERVIEW RESPONSE:" : "DEFECT OBSERVED:"}</span> {body}
      </div>
    </>
  );
}

/** Opens the high-resolution photograph in a new tab. The window is opened
 *  synchronously (a window opened after an await is blocked as a pop-up), then
 *  pointed at the full-size copy: the local blob, else the record copy, else
 *  the best inline image there is. Never navigates a data: URL directly, which
 *  browsers refuse for top-level navigation. */
async function openHiRes(a: Attachment, entityCode: string, visitId: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  try {
    let blob: Blob;
    try {
      blob = await fullPhotoBlob(a, entityCode, visitId);
    } catch {
      const inline = a.dataUrl || a.thumbDataUrl;
      if (!inline) throw new Error("no image");
      blob = await (await fetch(inline)).blob();
    }
    w.location.href = URL.createObjectURL(blob);
  } catch {
    w.close();
  }
}

/** The Photo column cell: ONE crisp 120x80 thumbnail, "Photo N" under it, the
 *  thumbnail a link to the full-size image. Never a photo block inside the
 *  row (Sarel, 28 Nov 2026). More than one photograph: the first is shown and
 *  the caption says how many more there are. */
function PhotoCell({
  photos,
  figureNo,
  entityCode,
  visitId,
  annexure,
}: {
  photos: Attachment[];
  figureNo: Map<string, number>;
  entityCode: string;
  visitId: string;
  annexure: boolean;
}) {
  if (photos.length === 0) return <span style={{ color: INK_SOFT }}>{"\u2014"}</span>;
  const first = photos[0];
  const nums = photos.map((a) => figureNo.get(a.id) ?? 0).filter(Boolean);
  const label = nums.length > 1 ? `Photos ${nums.join(", ")}` : `Photo ${nums[0] ?? ""}`;
  return (
    <a
      href={annexure ? `#fig-${figureNo.get(first.id) ?? 0}` : "#"}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => {
        e.preventDefault();
        void openHiRes(first, entityCode, visitId);
      }}
      style={{ display: "block", color: PURPLE, textDecoration: "none", fontSize: 9, fontWeight: 600 }}
    >
      {/* One small preview, never cropped; every photograph is in the Photographic evidence section. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
      <img
        src={first.thumbDataUrl || first.dataUrl}
        alt={label}
        style={{ display: "block", maxWidth: 120, maxHeight: 90, objectFit: "contain", borderRadius: 4, border: `1px solid ${LINE}`, marginBottom: 3 }}
      />
      {label}
      {annexure && <span style={{ color: INK_SOFT, fontWeight: 400 }}>{" \u2014 see Photographic evidence"}</span>}
    </a>
  );
}

/** One annexure figure: the full-size photograph (local blob, else record
 *  copy, else the best inline image) with "Figure N: Asset system - summary". */
function AnnexureFigure({ attachment, n, system, brief, entityCode, visitId, where, sameAs }: { sameAs?: number; attachment: Attachment; n: number; system: string; brief: string; entityCode: string; visitId: string; where: { ref: string; anchor: string; section: string; check: string } }) {
  const { url, thumbOnly } = useRecordImage(attachment, entityCode, visitId);
  const [px, setPx] = useState(0);
  if (!url) return null;
  const caption = attachment.caption?.trim() || brief; // the full note, never cut (Sarel, 7 Dec 2026)
  /* Printed about 85 mm wide (two to a page width). Disclosed, never "fixed" by upscaling. */
  const quality = px && !thumbOnly ? photoQuality(effectiveDpi(px, 85)) : null;
  return (
    <figure id={`fig-${n}`} className="report-card" style={{ margin: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob/data URL */}
      <img
        src={url}
        alt={attachment.caption?.trim() || `Figure ${n}`}
        /* The PDF draws the page as a picture, which would cut a 1600 px
           photograph to about 700 px. This flag tells it to lay the original
           over that spot at full size (reportPdf.ts). A thumbnail-only figure
           has nothing better to lay down, so it is not flagged. */
        {...(thumbOnly ? {} : { "data-pdf-photo": "1" })}
        onLoad={(e) => setPx(e.currentTarget.naturalWidth)}
        style={{ display: "block", width: "100%", height: "auto", maxHeight: 330, objectFit: "contain", background: "#F3F1F8", borderRadius: 6, border: `1px solid ${LINE}` }}
      />
      <figcaption style={{ fontSize: 10, lineHeight: 1.35, color: INK_SOFT, marginTop: 5 }}>
        Figure {n}: {system || "General"} &mdash; {sameAs ? `same finding as Figure ${sameAs}; see the note there.` : caption}
        {/* BACKGROUND (Sarel, 7 Dec 2026: "the short note doesn't give a lot of
            background. include the asset system and the reference to where it is
            referenced in the report"): what the photograph is of and which finding
            in this report cites it. */}
        <span data-testid="annexure-where" style={{ display: "block", marginTop: 2, fontSize: 9, color: INK }}>
          <strong>Asset system:</strong> {system || "General"}
          {" \u00B7 "}
          <strong>Referenced in:</strong>{" "}
          {where.ref ? <a href={`#${where.anchor}`} style={{ color: PURPLE, textDecoration: "underline" }}>{where.ref}</a> : "\u2014"}
          {` (${where.section})`}
          {where.check && <>{" \u00B7 "}<strong>Audit check:</strong> {where.check}</>}
        </span>
        {quality === "low" && <span style={{ color: "#8A5A00" }}> (low-resolution original: {effectiveDpi(px, 85)} ppi at this size)</span>}
      </figcaption>
    </figure>
  );
}

function Tag({ children, kind }: { children: React.ReactNode; kind: "cause" | "impact" }) {
  return (
    <span
      style={{
        display: "inline-block",
        margin: "0 4px 4px 0",
        padding: "1px 7px",
        borderRadius: 999,
        fontSize: 9.5,
        fontWeight: 600,
        whiteSpace: "nowrap",
        ...(kind === "cause"
          ? { background: PURPLE_SOFT, color: PURPLE, border: `1px solid ${PURPLE_SOFT}` }
          : { background: "#FFFFFF", color: INK_SOFT, border: `1px solid ${LINE}` }),
      }}
    >
      {children}
    </span>
  );
}

/** Red for Immediate, amber for Before next audit, green for Long term. */
function TimelineBadge({ timeline }: { timeline?: string }) {
  const bg: Record<string, string> = { Immediate: "#FBE4DE", "Before next audit": "#FDF0D5", "Long term": "#E1F1E8" };
  if (!timeline) return <span style={{ fontSize: 10, color: INK_SOFT }}>{"\u2014"}</span>;
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 9.5,
        fontWeight: 700,
        whiteSpace: "normal",
        overflowWrap: "normal",
        wordBreak: "keep-all",
        textAlign: "center",
        lineHeight: 1.25,
        background: bg[timeline] ?? PURPLE_SOFT,
        color: TIMELINE_COLOR[timeline] ?? INK,
      }}
    >
      {timeline}
    </span>
  );
}

/** The report reference as a cell: ORT-CIV-F-012. A dash until one is issued. */
function RefCell({ value, anchor, link }: { value: string; anchor?: string; link?: string }) {
  return (
    <td id={anchor} data-testid="report-ref" style={{ fontWeight: 700, fontSize: 9.5, color: PURPLE, wordBreak: "keep-all", letterSpacing: 0.2 }}>
      {link && value ? <a href={`#${link}`} style={{ color: "inherit", textDecoration: "underline" }}>{value}</a> : value || "\u2014"}
    </td>
  );
}

function TaggedList({ title, list, responses, requirementOf, checkOf }: { title: string; list: Finding[]; responses: Record<string, Response>; requirementOf: RequirementOf; checkOf?: CheckOf }) {
  /* No row has an action plan: the column is dropped and its width goes to
     Finding. Some do: it is capped at 15% and wraps. */
  const hasPlan = list.some((f) => f.actionPlan?.trim());
  return (
    <div style={{ padding: "20px 36px 0" }}>
      <SectionHeading>{title} &middot; {list.length}</SectionHeading>
      <table className="rr-table">
        <thead>
          <tr>
            <th style={{ width: "10%" }}>Ref</th>
            <th style={{ width: "15%" }}>Asset system</th>
            <th style={{ width: hasPlan ? "45%" : "57%" }}>Finding</th>
            <th style={{ width: hasPlan ? "15%" : "18%" }}>Timeline</th>
            {hasPlan && <th style={{ width: "15%" }}>Action plan</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((f) => (
            <tr key={f.id}>
              <RefCell value={findingRef(f)} />
              <td style={{ fontWeight: 600 }}>{f.system || "General"}</td>
              <td><FindingCell f={f} responses={responses} requirementOf={requirementOf} checkOf={checkOf} /></td>
              <td><TimelineBadge timeline={f.timeline} /></td>
              {hasPlan && <td className="rr-plan" style={{ color: f.actionPlan?.trim() ? INK : INK_SOFT }}>{f.actionPlan?.trim() || "\u2014"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pill2({ children, bg, fg }: { children: React.ReactNode; bg: string; fg: string }) {
  return (
    <span style={{ display: "inline-block", margin: "0 4px 3px 0", padding: "1px 8px", borderRadius: 999, fontSize: 9.5, fontWeight: 700, background: bg, color: fg }}>
      {children}
    </span>
  );
}

/** A category with nothing in it is one quiet line, not an empty table. */
/** Text that was typed as a dash list ("- one - two - three") prints as a list. */
function ListText({ text }: { text: string }) {
  const t = text.trim();
  const dashed = /^-\s/.test(t) || (t.match(/\s-\s+[A-Z]/g) ?? []).length >= 2;
  if (!dashed) return <>{t}</>;
  const items = t.split(/(?:^|\s)-\s+/).map((x) => x.trim()).filter(Boolean);
  if (items.length < 2) return <>{t}</>;
  return (
    <ul style={{ margin: 0, paddingLeft: 13 }}>
      {items.map((x, i) => <li key={i}>{x}</li>)}
    </ul>
  );
}

function NoneChip({ label, count }: { label: string; count: number }) {
  /* Nothing carries this tag: says so plainly, never "not assessed" (Sarel, 7 Dec 2026). */
  const zero = count === 0;
  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 10.5,
        fontWeight: 600,
        background: zero ? "#F3F1F8" : "#FBE4DE",
        color: zero ? INK_SOFT : "#B3261E",
        border: `1px solid ${zero ? LINE : "#F0B9AC"}`,
      }}
    >
      {label}: {count === 0 ? "None classified" : count}
    </span>
  );
}

/** Previous open findings at a glance, at the top of the report (Sarel, 5 Dec 2026):
 *  one panel with a proportion bar and the four statuses with their share. */
function PriorSummary({ previous }: { previous: PreviousFindingRow[] }) {
  if (previous.length === 0) return null;
  const b = priorBreakdown(previous.map((r) => (r.status === "Closed" || r.status === "Partially closed" || r.status === "Open - repeat" ? r.status : null)));
  const parts = [
    { label: "Closed", n: b.closed, color: "#1B7F4B" },
    { label: "Partially closed", n: b.partial, color: "#C58A1B" },
    { label: "Open (repeat)", n: b.open, color: "#B3261E" },
    { label: "Not verified", n: b.notVerified, color: "#8A8799" },
  ];
  const pct = (n: number) => Math.round((n / b.total) * 100);
  return (
    <div style={{ padding: "14px 36px 0" }}>
      <div
        data-testid="report-prior-breakdown"
        className="report-card rr-card"
        style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: "9px 14px", background: "#fff" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
          <div style={{ fontSize: 9.5, color: INK_SOFT, textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 600 }}>
            Previous open findings &mdash; status now
          </div>
          <div style={{ fontSize: 9.5, color: INK_SOFT }}>{b.total} carried in from earlier audits</div>
        </div>
        <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden", background: "#ECEAF3", marginBottom: 8 }} aria-hidden="true">
          {parts.filter((x) => x.n > 0).map((x) => (
            <div key={x.label} style={{ width: `${(x.n / b.total) * 100}%`, background: x.color }} />
          ))}
        </div>
        <div style={{ display: "flex" }}>
          {parts.map((x, i) => (
            <div key={x.label} style={{ flex: 1, paddingLeft: i === 0 ? 0 : 14, marginLeft: i === 0 ? 0 : 14, borderLeft: i === 0 ? "none" : `1px solid ${LINE}` }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span style={{ fontSize: 18, fontWeight: 700, color: x.n === 0 ? INK_SOFT : INK, lineHeight: 1 }}>{x.n}</span>
                <span style={{ fontSize: 10, color: INK_SOFT }}>{pct(x.n)}%</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 5, fontSize: 10, color: INK }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, background: x.color, display: "inline-block" }} />
                {x.label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The audit's recorded dates, e.g. "29 Sep \u2013 2 Oct 2026". Nothing is guessed: empty when not recorded. */
function auditPeriodOf(e: { auditFrom?: string; auditTo?: string } | undefined): string {
  if (!e?.auditFrom) return "";
  const d = (iso: string) => new Date(`${iso}T00:00:00`);
  const a = d(e.auditFrom);
  const b = e.auditTo ? d(e.auditTo) : a;
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const opt = (x: Date, y: boolean) => `${x.getDate()} ${M[x.getMonth()]}${y ? ` ${x.getFullYear()}` : ""}`;
  return a.getTime() === b.getTime() ? opt(a, true) : `${opt(a, false)} \u2013 ${opt(b, true)}`;
}

function SectionHeading({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <h2 id={id} style={{ fontSize: 13, fontWeight: 700, color: PURPLE, margin: "0 0 10px" }}>{children}</h2>
  );
}

/** `/report?discipline=all` — the whole airport in one report. */
/** One earlier-audit finding that was open coming into this visit, with its
 *  status now and the comments recorded against it. Built in report/page.tsx
 *  from carryforward + the verifications, so this component stays pure. */
export interface PreviousFindingRow {
  key: string;
  /** Carried from an earlier visit: its own report ref. Seeded from ACSA's portal: ACSA's own number. */
  ref: string;
  discipline: string;
  system: string;
  raisedAt: string;
  finding: string;
  rating: string;
  status: string;
  comments: string[];
}

export const ALL_DISCIPLINES_LABEL = "All disciplines";

export default function ReviewRiskReport({
  findings: allFindings,
  discipline,
  entityCode,
  responses,
  evidenceItems,
  visitLabel,
  previous = [],
  photoAnnexure = false,
  approval = null,
  revisionLabel,
  compliantFindings,
  compliantCounted,
}: {
  findings: Finding[];
  discipline: string;
  entityCode: string;
  responses: Record<string, Response>;
  /** Every evidence request at this entity, NOT pre-scoped — scoped to
   *  `discipline` below the same way EvidenceReviewView.tsx's own tab
   *  scopes it, via disciplineFor() against this entity's register, so
   *  this report never disagrees with the real Evidence tab about which
   *  discipline a request belongs to. */
  evidenceItems: EvidenceItem[];
  visitLabel: string;
  auditor: string;
  /** Findings left open by earlier audits, with where each stands now. */
  previous?: PreviousFindingRow[];
  /** "Include Photographic Annexure": a 2-up grid of full-size photographs
   *  at the very end of the report. Off by default. */
  photoAnnexure?: boolean;
  /** Set only when a named, independent approver has approved a Final issue. */
  approval?: { approvedBy: string; approvedAt: string } | null;
  revisionLabel?: string;
  /** THE FULL VERSION (Sarel, 8 Dec 2026: "another version of the report which
   *  includes all compliant notes as well"). When given, the compliant notes are
   *  listed in their own section after the observations, with their photographs.
   *  They are never counted among the findings, so every headline number stays
   *  the same in both versions. Omitted = the normal report. */
  compliantFindings?: Finding[];
  /** The compliant audit checks in scope, used ONLY to count them per asset system
   *  in the page-one breakdown (they are not findings and are never listed unless
   *  `compliantFindings` is also given). */
  compliantCounted?: Finding[];
}) {
  const airport = entityOf(entityCode);
  const visitId = useStore((st) => st.visit);

  /* INTERNAL FINDINGS NEVER REACH THIS REPORT — Sarel: "add an option in
   *  root cause to tag rows 'internal' to keep as our internal info and
   *  not make it into any reports." Filtered once, here, before every
   *  count/section below reads `findings` — the one place this report
   *  is built, so there is no second spot that could forget this and
   *  let one slip into the "All findings" table, a count, or a percent. */
  const findings = useMemo(() => allFindings.filter((f) => !f.internalOnly), [allFindings]);

  const sorted = useMemo(
    () =>
      [...findings].sort((a, b) =>
        (a.system || "").localeCompare(b.system || "") || (a.refNo ?? Infinity) - (b.refNo ?? Infinity) || a.id.localeCompare(b.id)
      ),
    [findings]
  );

  const nonCompliances = findings.filter((f) => findingTypeFor(f) === "non-compliance").length;
  const observations = findings.filter((f) => findingTypeFor(f) === "observation").length;
  const awaitingEvidence = findings.filter((f) => findingTypeFor(f) === "needs-evidence").length;
  /* Two separate tags, reported separately (Sarel, 26 Nov 2026): an
     immediate safety concern is not the same call as a critical item. */
  const safetyList = findings.filter((f) => f.safetyTag);
  const criticalList = findings.filter((f) => f.critical);
  const byTimeline = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of TIMELINES) counts[t] = 0;
    let notSet = 0;
    for (const f of findings) {
      if (f.timeline && TIMELINES.includes(f.timeline)) counts[f.timeline]++;
      else notSet++;
    }
    return { counts, notSet };
  }, [findings]);
  const immediate = byTimeline.counts["Immediate"] ?? 0;

  const rootCauseCounts = useMemo(
    () => countByMultiSelect(findings, (f) => f.rootCauseCategories),
    [findings]
  );
  const impactCounts = useMemo(
    () => countByMultiSelect(findings, (f) => f.impactAreas),
    [findings]
  );

  /* PAGE 1: when nothing has a root cause or impact yet, two tables of zeroes
     say nothing. Count the findings that carry at least one of either. */
  const categorised = findings.filter((f) => (f.rootCauseCategories ?? []).length > 0 || (f.impactAreas ?? []).length > 0).length;

  /* EVIDENCE REQUESTED, scoped to this discipline — same checkDisciplineOf
     map EvidenceReviewView.tsx builds for its own "By discipline" tab, not
     a second lookup invented here. */
  const checkDisciplineOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of checksAt(entityCode)) m.set(c.id, c.discipline);
    return (id: string) => m.get(id);
  }, [entityCode]);
  const evidenceForDiscipline = useMemo(
    () =>
      [...(discipline === ALL_DISCIPLINES_LABEL
        ? dedupeEvidence(evidenceItems)
        : dedupeEvidence(evidenceItems.filter((e) => disciplineFor(e, checkDisciplineOf) === discipline)))].sort(
        (a, b) => (a.refNo ?? Infinity) - (b.refNo ?? Infinity)
      ),
    [evidenceItems, checkDisciplineOf, discipline]
  );

  /* QUICK WINS — the one list Sarel's own workflow notes this session
     asked for by name: every Immediate-timeline finding, pulled out on its
     own rather than left as a single row of the distribution table below. */
  const quickWins = useMemo(
    () => sorted.filter((f) => f.timeline === "Immediate"),
    [sorted]
  );

  /* ACTION & IMPROVEMENT PLAN — only findings that actually carry one; an
     empty report here is itself information (nothing has been planned
     yet), not an error, so it is shown as a sentence, not an empty table. */

  /* GENERAL COMMENTS (Sarel, 9 Dec 2026): findings tied to the discipline or an asset
     system but NOT to a particular audit check are addressed separately, so they
     are kept out of the detailed tables below and shown first on page two. They
     are still findings and are counted in every figure on page one. */
  const isGeneral = (f: Finding) => !f.checkId;
  const generalList = sorted.filter(isGeneral);
  const generalByDiscipline = generalList.filter((f) => !f.system?.trim());
  const generalSystems = useMemo(() => {
    const m = new Map<string, Finding[]>();
    for (const f of generalList) {
      const k = f.system?.trim();
      if (!k) continue;
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [generalList]);
  const detailed = sorted.filter((f) => !isGeneral(f));
  const ncList = detailed.filter((f) => findingTypeFor(f) === "non-compliance");
  /* Something still waiting for evidence is reported as that, never as a
     non-compliance (Sarel, 5 Dec 2026): its own section, after the real ones. */
  const evList = detailed.filter((f) => findingTypeFor(f) === "needs-evidence");
  const obsList = detailed.filter((f) => findingTypeFor(f) !== "non-compliance" && findingTypeFor(f) !== "needs-evidence" && findingTypeFor(f) !== "compliant");
  const compliantList = useMemo(
    () => [...(compliantFindings ?? [])].sort((a, b) => (a.system || "").localeCompare(b.system || "") || a.id.localeCompare(b.id)),
    [compliantFindings]
  );
  const withCompliant = compliantFindings !== undefined;

  /* PAGE ONE: ONE ROW PER ASSET SYSTEM (Sarel, 9 Dec 2026). Same four categories as
     the cards above: a finding is a non-compliance, an observation or awaiting
     evidence, and Findings is their sum. Compliant is the audit checks answered
     compliant: not findings, so never part of that sum. */
  const systemRows = useMemo(() => {
    const rows = new Map<string, { system: string; compliant: number; nc: number; obs: number; ev: number }>();
    const row = (name: string) => {
      const k = name.trim() || "General (no asset system)";
      if (!rows.has(k)) rows.set(k, { system: k, compliant: 0, nc: 0, obs: 0, ev: 0 });
      return rows.get(k)!;
    };
    for (const f of findings) {
      const t = findingTypeFor(f);
      const r = row(f.system || "");
      if (t === "non-compliance") r.nc++;
      else if (t === "needs-evidence") r.ev++;
      else if (t !== "compliant") r.obs++;
    }
    for (const f of compliantCounted ?? compliantFindings ?? []) row(f.system || "").compliant++;
    return [...rows.values()].sort((a, b) => a.system.localeCompare(b.system));
  }, [findings, compliantCounted, compliantFindings]);

  /* The linked audit check's own wording, so a finding whose text is only that
     question can be caught (see reportText.ts). */
  const requirementOf = useMemo<RequirementOf>(() => {
    const m = new Map<string, string>();
    for (const c of checksAt(entityCode)) m.set(c.id, c.requirement);
    return (id) => (id ? m.get(id) : undefined);
  }, [entityCode]);
  const checkOf = useMemo<CheckOf>(() => {
    const m = new Map<string, { question: string | null; requirement: string }>();
    for (const c of checksAt(entityCode)) m.set(c.id, c);
    return (id) => m.get(id);
  }, [entityCode]);

  /* Figure numbers run through the report in print order: non-compliances,
     then observations. One number per photograph, never reused. */
  const figureNo = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const f of [...generalList, ...ncList, ...obsList, ...compliantList])
      for (const a of f.attachments) if (a.kind === "photo" && (a.thumbDataUrl || a.dataUrl)) m.set(a.id, ++n);
    return m;
  }, [generalList, ncList, obsList, compliantList]);

  /* The annexure: every photograph, in figure order, with the one-line summary
     of the finding it belongs to. */
  const annexureItems = useMemo(
    () =>
      [...generalList, ...ncList, ...obsList, ...compliantList].flatMap((f) => {
        /* A figure shows the asset: caption it with what was SEEN when the finding records a sighting. */
        const parts = findingParts(f, responses, requirementOf);
        const brief = sightingSentence(`${parts.lead} ${parts.note}`) ?? reportFindingText(f, requirementOf(f.checkId)).text;
        return f.attachments
          .filter((a) => a.kind === "photo" && (a.thumbDataUrl || a.dataUrl))
          .map((a) => ({ a, f, brief, where: { ref: findingRef(f), anchor: `f-${f.id}`, section: isGeneral(f) ? "General comments" : f.findingType === "compliant" ? "Compliant notes" : f.findingType === "observation" ? "Observations" : "Non-compliances", check: checkRefOf(f.checkId) ?? "" } }));
      }),
    [generalList, ncList, obsList, compliantList, requirementOf, responses]
  );

  /* BEFORE YOU PUBLISH — findings whose wording needs the auditor: too short to
     stand as a finding, or only the audit question. Screen only. Raw text with
     fillers is cleaned automatically and is not listed. */
  const wordingWarnings = useMemo(
    () =>
      [...generalList, ...ncList, ...obsList]
        .map((f) => ({ f, t: reportFindingText(f, requirementOf(f.checkId)) }))
        .filter((x) => x.t.flags.length > 0),
    [generalList, ncList, obsList, requirementOf]
  );

  /* HEADLINE NUMBERS. "Immediate action required" is ONE figure: a finding
     counts once whether it is tagged a safety concern, critical, on an
     Immediate timeline, or any mix. */
  const immediateAction = findings.filter((f) => f.safetyTag || f.critical || f.timeline === "Immediate");
  const routine = findings.filter((f) => f.timeline === "Before next audit" || f.timeline === "Long term");
  const evidenceOutstanding = evidenceForDiscipline.filter((e) =>
    ["notStarted", "requested", "uploaded", "insufficient", "unavailable"].includes(trackingStage(e))
  );
  /* Same row layout for both lists — Sarel, 26 Nov 2026: observations get
     their own section instead of sharing one table with non-compliances. */
  const findingsTable = (list: Finding[], groups?: { label: string; list: Finding[] }[]) => {
    /* The Action plan column is only there when at least one row has a plan;
       otherwise its width goes to Finding and Root cause. */
    const hasPlan = list.some((f) => f.actionPlan?.trim());
    /* The Photo column is a fixed 130px; the rest share what is left. */
    const w = hasPlan
      ? { ref: "11%", asset: "12%", finding: "23%", cause: "17%", time: "13%", plan: "12%", photo: 130 }
      : { ref: "11%", asset: "13%", finding: "28%", cause: "18%", time: "14%", plan: "0", photo: 130 };
    const unassessed = list.every((f) => !f.timeline && (f.rootCauseCategories ?? []).length === 0 && (f.impactAreas ?? []).length === 0);
    return (
      <>
      {unassessed && list.length > 0 && (
        <p data-testid="report-unassessed-note" style={{ fontSize: 10, color: INK_SOFT, margin: "0 0 6px" }}>Root cause, impact and urgency have not yet been assessed for these findings (post-audit triage). A dash means not yet assessed.</p>
      )}
      <table className="rr-table rr-findings">
        <thead>
          <tr>
            <th style={{ width: w.ref }}>Ref</th>
            {!groups && <th style={{ width: w.asset }}>Asset system</th>}
            <th style={{ width: w.finding }}>Finding &amp; technical observation</th>
            <th style={{ width: w.cause }}>Root cause &amp; impact</th>
            <th style={{ width: w.time }}>Urgency</th>
            {hasPlan && <th style={{ width: w.plan }}>Action plan</th>}
            <th style={{ width: w.photo }}>Photo</th>
          </tr>
        </thead>
        {(groups ?? [{ label: "", list }]).flatMap((g) => [
          groups ? (
            <tbody key={`g-${g.label}`} className="rr-unit">
              <tr>
                <td colSpan={5 + (hasPlan ? 1 : 0)} className="rr-group">{g.label} &middot; {g.list.length}</td>
              </tr>
            </tbody>
          ) : null,
          ...g.list.map((f) => {
          const photos = f.attachments.filter((a) => a.kind === "photo" && (a.thumbDataUrl || a.dataUrl));
          return (
            <tbody key={f.id} className="rr-unit">
              <tr>
                <RefCell value={findingRef(f)} anchor={`f-${f.id}`} />
                {!groups && (
                <td>
                  <div style={{ fontWeight: 700 }}>{f.system || "General"}</div>
                </td>
                )}
                <td>
                  <FindingCell f={f} responses={responses} requirementOf={requirementOf} checkOf={checkOf} />
                </td>
                <td>
                  {(f.rootCauseCategories ?? []).length === 0 && (f.impactAreas ?? []).length === 0 ? (
                    <span style={{ color: INK_SOFT }}>{"\u2014"}</span>
                  ) : (
                    <>
                      {(f.rootCauseCategories ?? []).length > 0 && (
                        <div className="rr-tagblock">
                          <div className="rr-taglabel">Possible root cause / contributing factor</div>
                          {(f.rootCauseCategories ?? []).map((c) => <Tag key={c} kind="cause">{c}</Tag>)}
                          <div style={{ fontSize: 9, color: INK_SOFT }}>{f.rootCauseConfirmed ? "Confirmed with airport" : "Not yet confirmed"}</div>
                        </div>
                      )}
                      {(f.impactAreas ?? []).length > 0 && (
                        <div className="rr-tagblock">
                          <div className="rr-taglabel">Impact</div>
                          {(f.impactAreas ?? []).map((a) => <Tag key={a} kind="impact">{a}</Tag>)}
                        </div>
                      )}
                    </>
                  )}
                </td>
                <td>
                  <TimelineBadge timeline={f.timeline} />
                  {(priorityFor(f) || f.timeline) && <div style={{ fontSize: 9, color: INK_SOFT, marginTop: 4 }}>{priorityFor(f) ? `Priority ${priorityFor(f)!.priority}` : "Risk not assessed"}</div>}
                </td>
                {hasPlan && <td className="rr-plan" style={{ color: f.actionPlan ? undefined : INK_SOFT }}>{f.actionPlan || "\u2014"}</td>}
                <td>
                  <PhotoCell photos={photos} figureNo={figureNo} entityCode={entityCode} visitId={visitId} annexure={photoAnnexure} />
                </td>
              </tr>
            </tbody>
          );
          }),
        ])}
      </table>
      </>
    );
  };

  /* Compliant notes: the check, what was seen or recorded, and the photographs.
     No root cause, urgency or action plan: nothing is wrong. */
  const compliantTable = (list: Finding[]) => (
    <table className="rr-table" data-testid="report-compliant-notes">
      <thead>
        <tr>
          <th style={{ width: "11%" }}>Ref</th>
          <th style={{ width: "14%" }}>Asset system</th>
          <th style={{ width: "57%" }}>Audit check and note</th>
          <th style={{ width: 130 }}>Photo</th>
        </tr>
      </thead>
      {list.map((f) => {
        const { lead, note } = findingParts(f, responses, requirementOf);
        const req = f.checkId ? requirementOf(f.checkId)?.trim() : undefined;
        const ref = checkRefOf(f.checkId);
        const photos = f.attachments.filter((a) => a.kind === "photo" && (a.thumbDataUrl || a.dataUrl));
        return (
          <tbody key={f.id} className="rr-unit">
            <tr>
              <RefCell value={findingRef(f)} anchor={`f-${f.id}`} />
              <td style={{ fontWeight: 700 }}>{f.system || "General"}</td>
              <td>
                {req && (
                  <div style={{ fontSize: 9, lineHeight: 1.35, color: INK_SOFT, marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, letterSpacing: "0.04em" }}>AUDIT CHECK{ref ? ` ${ref}` : ""} &mdash; REQUIREMENT:</span> {req}
                  </div>
                )}
                {lead}
                {note && <div style={{ marginTop: 4, color: INK_SOFT }}>{note}</div>}
              </td>
              <td>
                <PhotoCell photos={photos} figureNo={figureNo} entityCode={entityCode} visitId={visitId} annexure={photoAnnexure} />
              </td>
            </tr>
          </tbody>
        );
      })}
    </table>
  );

  /* Rows that still need evidence: what was reported, and what would verify it.
     No root cause, urgency or "defect" wording: nothing has been found wrong. */
  const evidenceFindingsTable = (list: Finding[]) => (
    <table className="rr-table" data-testid="report-awaiting-evidence">
      <thead>
        <tr>
          <th style={{ width: "10%" }}>Ref</th>
          <th style={{ width: "13%" }}>Asset system</th>
          <th style={{ width: "39%" }}>What was reported</th>
          <th style={{ width: "38%" }}>Evidence needed to verify</th>
        </tr>
      </thead>
      {list.map((f) => {
        const { lead, note } = findingParts(f, responses, requirementOf);
        const req = f.checkId ? requirementOf(f.checkId)?.trim() : undefined;
        const ref = checkRefOf(f.checkId);
        return (
          <tbody key={f.id} className="rr-unit">
            <tr>
              <RefCell value={findingRef(f)} anchor={`f-${f.id}`} />
              <td style={{ fontWeight: 700 }}>{f.system || "General"}</td>
              <td>
                {req && (
                  <div style={{ fontSize: 9, lineHeight: 1.35, color: INK_SOFT, marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, letterSpacing: "0.04em" }}>AUDIT CHECK{ref ? ` ${ref}` : ""} &mdash; REQUIREMENT:</span> {req}
                  </div>
                )}
                {lead}
              </td>
              <td>{note ? <ListText text={note} /> : <span style={{ color: INK_SOFT }}>Not yet specified</span>}</td>
            </tr>
          </tbody>
        );
      })}
    </table>
  );

  const generated = new Date();
  /* Strings that go into CSS `content:`; quotes and backslashes removed so a name
     can never break out of the declaration. */
  const cssSafe = (t: string) => t.replace(/["\\\n]/g, " ");
  const runningHead = cssSafe(reportRunningHead({ airportName: airport.name, discipline, revision: revisionLabel }));
  const stamp = cssSafe(
    `${generated.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })} ${generated.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}`
  );

  return (
    <div style={{ background: "#FFFFFF", color: INK, fontFamily: "Arial, Helvetica, sans-serif" }}>
      <style>{`
        /* The app-wide shell rule (globals.css: "html, body { height: 100%;
           overflow: hidden }") clips THIS page to one viewport-tall "page"
           with no second page ever generated — print pagination needs
           overflow content to actually overflow somewhere, and a hidden,
           100%-height body never does. /report has no shell to protect
           (it's outside the (app) route group), so it opts back into
           ordinary document scrolling, on screen and in print alike. */
        html, body { height: auto !important; overflow: visible !important; background: #FFFFFF !important; }
        /* PRINT ARCHITECTURE — Sarel, 27 Nov 2026. A4 portrait, 15/12mm margins.
           Running header (pages 2+) and footer (timestamp, disclaimer, "Page X of
           Y") sit in the page margin boxes, so they print on every page and never
           collide with content. Table headers repeat on each page a table
           continues onto; rows, cards, KPI boxes and a finding's photographs are
           never split; a table's first row is kept with its header and its last
           row with the one before, so no single row is stranded. The "Download
           PDF" button draws the same header, footer, repeated table headers and
           break rules itself (src/lib/reportPdf.ts), because it builds the file
           from an image of this page rather than the browser's print engine. */
        @page {
          size: A4 portrait;
          margin: 15mm 12mm 15mm 12mm;
          @top-left { content: "${runningHead}"; font-family: Arial, Helvetica, sans-serif; font-size: 8px; color: ${INK_SOFT}; }
          @bottom-left { content: "Generated ${stamp} \\00B7 ${statusFor(approval) === "Final" ? "Final report" : "Audit report, updated as the audit progresses"}${FOOTER_BUILD}"; font-family: Arial, Helvetica, sans-serif; font-size: 7.5px; color: ${INK_SOFT}; }
          @bottom-right { content: "Page " counter(page) " of " counter(pages); font-family: Arial, Helvetica, sans-serif; font-size: 8px; color: ${INK_SOFT}; }
        }
        @page :first { @top-left { content: none; } }
        @media screen {
          .rr-report-page { max-width: 860px; margin: 24px auto 64px; box-shadow: 0 1px 10px rgba(0,0,0,0.12); }
        }
        @media print {
          .rr-report-toolbar, .rr-noprint { display: none !important; }
          .rr-report-page { box-shadow: none; }
          thead { display: table-header-group !important; }
          tr, .report-card, .metric-box, .rr-card, figure { break-inside: avoid !important; page-break-inside: avoid !important; }
          tbody.rr-unit { break-inside: avoid; page-break-inside: avoid; }
          h2 { break-after: avoid; page-break-after: avoid; }
          .rr-table tbody tr:first-child { break-after: avoid; }
          .rr-table tbody tr:last-child { break-before: avoid; }
          .rr-annexure, .rr-newpage { break-before: page; page-break-before: always; }
        }
        .rr-tagblock { margin-bottom: 6px; }
        .rr-taglabel { font-size: 8px; font-weight: 700; letter-spacing: .03em; overflow-wrap: normal; word-break: normal; text-transform: uppercase; color: #6B6880; margin-bottom: 3px; }
        .rr-table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
        .rr-table th { background: ${PURPLE}; color: #FFFFFF; text-align: left; padding: 8px 10px; font-weight: 600; font-size: 10.5px; }
        .rr-table td { padding: 8px 8px; border-bottom: 1px solid ${LINE}; vertical-align: top; color: ${INK}; overflow-wrap: break-word; }
        .rr-table tbody:nth-of-type(even) td, .rr-table tbody tr:nth-child(even) td { background: #FAF9FC; }
        /* Action plan: captured in a large box, printed small so the plan does not dominate the row. */
        .rr-table td.rr-plan { font-size: 9px; line-height: 1.3; }
        .rr-table td.rr-group { background: #EFEBF8 !important; color: #3B2A73; font-weight: 700; font-size: 10.5px; padding: 5px 8px; }
        .rr-table.rr-compact { font-size: 9.5px; }
        .rr-table.rr-compact th { padding: 3px 6px; font-size: 9px; line-height: 1.2; }
        .rr-table.rr-compact td { padding: 1px 6px; line-height: 1.2; vertical-align: middle; }
        .rr-table.rr-amber th { background: ${TIMELINE_COLOR.Immediate}; }
        .rr-table.rr-amber tr:nth-child(even) td { background: ${AMBER_SOFT}; }
      `}</style>

      {wordingWarnings.length > 0 && (
        <div
          className="rr-noprint"
          data-html2canvas-ignore="true"
          role="alert"
          style={{ maxWidth: 860, margin: "16px auto 0", padding: "10px 14px", border: "1px solid #F0C36D", background: "#FFF8E6", borderRadius: 8, fontSize: 12, color: INK }}
        >
          <strong>Before you publish: {wordingWarnings.length} finding{wordingWarnings.length === 1 ? "" : "s"} need{wordingWarnings.length === 1 ? "s" : ""} wording.</strong>{" "}
          Open Triage and use <em>Clean up wording</em> (AI or Basic tidy), then approve the result. Nothing is rewritten here without you.
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {wordingWarnings.map(({ f, t }) => (
              <li key={f.id}>
                <strong>{f.system || "General"}</strong>:{" "}
                {t.flags.includes("question-only")
                  ? `"${briefOf(t.raw, 60)}" is only the audit-check question; say what was actually found`
                  : `"${t.raw}" is too short to stand as a finding`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="rr-report-page" style={{ padding: "0 0 24px" }}>
        {/* HEADER BAND — same shape as ACSA's own report cover: eyebrow,
            discipline + airport, then the audit-identity line. */}
        <div style={{ background: PURPLE, color: "#FFFFFF", padding: "16px 36px" }}>
          <div style={{ fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", opacity: 0.85 }}>
            Asset Assurance Audit Report
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 700, margin: "6px 0 0" }}>
            {airport.name}
          </h1>
          <div style={{ fontSize: 16, fontWeight: 600, marginTop: 4 }}>{discipline}</div>
          <div data-testid="report-status" style={{ display: "inline-block", marginTop: 10, marginRight: 0, padding: "3px 10px", border: "1px solid rgba(255,255,255,0.6)", borderRadius: 4, fontSize: 10.5, letterSpacing: 0.8, textTransform: "uppercase" }}>
            {statusLabel(statusFor(approval))}{revisionLabel ? ` \u00b7 ${revisionLabel}` : ""}
          </div>
          <span data-testid="report-doc-control" style={{ marginLeft: 10, fontSize: 10.5, opacity: 0.8 }}>
            Prepared by the TPJV audit team &middot; {approval ? `Approved by ${approval.approvedBy}` : "Not yet approved"} &middot; Issued to ACSA Asset Assurance only
          </span>
          {statusFor(approval) === "Final" && approval && <div data-testid="report-approval" style={{ fontSize: 11, opacity: 0.9, marginTop: 6 }}>Approved by {approval.approvedBy} on {approval.approvedAt}</div>}
          <div style={{ fontSize: 12, opacity: 0.85, marginTop: 8 }}>
            Audit period: {auditPeriodOf(airport) || visitLabel} &middot; Generated {generated.toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}
          </div>
        </div>

        {/* KPI STRIP — four cards (Sarel, 27 Nov 2026): the old six tiles and
            the "how to read the counts" explainer are gone; each card says what
            it counts. A finding counts once in "Immediate action required"
            however many of its tags apply. */}
        <div style={{ display: "flex", gap: 12, padding: "14px 36px 0" }}>
          {(
            [
              {
                label: "Total findings",
                n: findings.length,
                tone: "",
                sub: (
                  <>
                    <Pill2 bg="#FBE4DE" fg="#B3261E">{nonCompliances} non-compliance{nonCompliances === 1 ? "" : "s"}</Pill2>
                    <Pill2 bg={PURPLE_SOFT} fg={PURPLE}>{observations} observation{observations === 1 ? "" : "s"}</Pill2>
                    {awaitingEvidence > 0 && <Pill2 bg="#FFF3D6" fg="#8A5A00">{awaitingEvidence} awaiting evidence</Pill2>}
                  </>
                ),
              },
              {
                label: "Immediate action required",
                n: immediateAction.length,
                tone: "imm",
                sub: (
                  <span>
                    {urgencyStatement(assessment(findings), new Set([...safetyList, ...criticalList].map((f) => f.id)).size)}
                  </span>
                ),
              },
              {
                label: "Routine / before next audit",
                n: routine.length,
                tone: "",
                sub: (
                  <span>
                    {byTimeline.counts["Before next audit"]} before next audit &middot; {byTimeline.counts["Long term"]} long term
                    {byTimeline.notSet ? ` \u00b7 ${byTimeline.notSet} not yet timed` : ""}
                  </span>
                ),
              },
              {
                label: "Evidence outstanding",
                n: evidenceOutstanding.length,
                tone: "",
                sub: <span>of {evidenceForDiscipline.length} requested</span>,
              },
            ] as { label: string; n: number; tone: string; sub: React.ReactNode }[]
          ).map(({ n, label, tone, sub }) => (
            <div
              key={label}
              className="report-card metric-box rr-card"
              style={{ flex: 1, background: PURPLE_SOFT, border: `1px solid ${LINE}`, borderRadius: 10, padding: "9px 12px" }}
            >
              <div style={{ fontSize: 9.5, color: INK_SOFT, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: tone === "imm" ? TIMELINE_COLOR.Immediate : INK, marginTop: 1, lineHeight: 1.1 }}>{n}</div>
              <div style={{ fontSize: 9.5, color: INK_SOFT, marginTop: 4, lineHeight: 1.5 }}>{sub}</div>
            </div>
          ))}
        </div>

        {/* PAGE ONE STATS (Sarel, 7 Dec 2026: "add the rest of the stats and
            summaries to the first page"): timeline, root cause and impact side by
            side, counted with the SAME countByMultiSelect every other roll-up uses
            ("one finding with 2 categories counts once in each"). */}
        {/* THE SUMMARY IN WORDS (Sarel, 10 Dec 2026): the message before the tables.
            Built only from the counts on this page, so it can never disagree with them. */}
        <p data-testid="report-summary" style={{ margin: 0, padding: "10px 36px 0", fontSize: 10.5, lineHeight: 1.45, color: INK }}>
          <strong>Summary.</strong>{" "}
          {systemRows.reduce((n, r) => n + r.compliant, 0)} audit check{systemRows.reduce((n, r) => n + r.compliant, 0) === 1 ? " was" : "s were"} answered compliant.{" "}
          {nonCompliances} non-compliance{nonCompliances === 1 ? " and " : "s and "}{observations} observation{observations === 1 ? " were" : "s were"} raised
          {awaitingEvidence > 0 ? `, and ${awaitingEvidence} item${awaitingEvidence === 1 ? " is" : "s are"} awaiting evidence from the airport` : ""}.
          {evidenceForDiscipline.length > 0 ? ` ${evidenceOutstanding.length} of ${evidenceForDiscipline.length} evidence requests are still outstanding.` : ""}
          {previous.length > 0 ? ` Of ${previous.length} findings carried in from earlier audits, ${previous.filter((r) => r.status === "Closed").length} ${previous.filter((r) => r.status === "Closed").length === 1 ? "is" : "are"} closed, ${previous.filter((r) => r.status === "Open - repeat" || r.status === "Partially closed").length} remain open and ${previous.filter((r) => r.status !== "Closed" && r.status !== "Open - repeat" && r.status !== "Partially closed").length} are not yet verified.` : ""}
        </p>

        {/* PAGE ONE READS TOP TO BOTTOM (Sarel, 9 Dec 2026: "too busy and scattered"):
            1 header, 2 the four headline numbers, 3 the per-asset-system breakdown,
            4 timeline | root cause | impact in one band, 5 previous findings and
            tags, 6 the notice. */}
        <div data-testid="report-system-breakdown" style={{ padding: "14px 36px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ whiteSpace: "nowrap", flexShrink: 0 }}><SectionHeading>Breakdown by asset system &middot; {discipline}</SectionHeading></div>
            {/* A tag with nothing against it is a quiet chip. */}
            <div style={{ display: "flex", flexWrap: "nowrap", gap: 6, justifyContent: "flex-end", whiteSpace: "nowrap", transform: "scale(0.9)", transformOrigin: "right top" }}>
              <NoneChip label="Immediate safety concerns" count={safetyList.length} />
              <NoneChip label="Critical items" count={criticalList.length} />
              {withCompliant && (
                <span style={{ display: "inline-block", padding: "3px 10px", borderRadius: 999, fontSize: 10.5, fontWeight: 600, background: "#E3F3EA", color: "#1B7F4B", border: "1px solid #B9DEC7" }}>
                  Full version: {compliantList.length} compliant note{compliantList.length === 1 ? "" : "s"} included
                </span>
              )}
            </div>
          </div>
          <table className="rr-table rr-compact">
            <colgroup><col style={{ width: "32%" }} />{[0, 1, 2, 3, 4].map((i) => <col key={i} style={{ width: "13.6%" }} />)}</colgroup>
            <thead>
              <tr>
                <th>Asset system</th>
                <th style={{ textAlign: "right" }}>Compliant</th>
                <th style={{ textAlign: "right" }}>Non-compliant</th>
                <th style={{ textAlign: "right" }}>Observations</th>
                <th style={{ textAlign: "right" }}>Awaiting evidence</th>
                <th style={{ textAlign: "right" }}>Total findings</th>
              </tr>
            </thead>
            <tbody>
              {systemRows.map((r) => (
                <tr key={r.system}>
                  <td style={{ fontWeight: 600 }}>{r.system}</td>
                  <td style={{ textAlign: "right" }}>{r.compliant}</td>
                  <td style={{ textAlign: "right" }}>{r.nc}</td>
                  <td style={{ textAlign: "right" }}>{r.obs}</td>
                  <td style={{ textAlign: "right" }}>{r.ev}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{r.nc + r.obs + r.ev}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700 }}>
                <td>Total</td>
                <td style={{ textAlign: "right" }}>{systemRows.reduce((n, r) => n + r.compliant, 0)}</td>
                <td style={{ textAlign: "right" }}>{nonCompliances}</td>
                <td style={{ textAlign: "right" }}>{observations}</td>
                <td style={{ textAlign: "right" }}>{awaitingEvidence}</td>
                <td style={{ textAlign: "right" }}>{findings.length}</td>
              </tr>
            </tbody>
          </table>
          <p style={{ fontSize: 9, color: INK_SOFT, margin: "4px 0 0", lineHeight: 1.5 }}>
          Compliant checks are not findings. Total findings = non-compliant + observations + awaiting evidence (reported as in place, nothing sighted yet).
        </p>
        </div>

        {categorised === 0 ? (
          /* Nothing categorised yet: the timeline is one horizontal strip, with the root cause / impact note beside it. */
          <div style={{ display: "flex", gap: 12, padding: "14px 36px 0", alignItems: "stretch" }}>
            <div style={{ flex: 3, minWidth: 0 }}>
              <SectionHeading>Findings by timeline</SectionHeading>
              <div style={{ display: "flex", gap: 8 }}>
                {[...TIMELINES.map((t) => ({ label: (t === "Before next audit" ? "Next audit" : t) as string, n: byTimeline.counts[t], color: TIMELINE_COLOR[t] as string })), { label: "Not set", n: byTimeline.notSet, color: INK_SOFT as string }].map((x) => (
                  <div key={x.label} className="rr-card" style={{ flex: 1, border: `1px solid ${LINE}`, borderRadius: 8, padding: "4px 8px", background: "#fff", display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 4 }}>
                    <span style={{ fontSize: 9, fontWeight: 700, color: x.color, whiteSpace: "nowrap" }}>{x.label}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap" }}>{x.n} <span style={{ fontSize: 8.5, fontWeight: 400, color: INK_SOFT }}>{findings.length ? Math.round((x.n / findings.length) * 100) : 0}%</span></span>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ flex: 2, minWidth: 0, alignSelf: "flex-end" }}>
              <div className="rr-card" style={{ padding: "6px 12px", borderRadius: 8, background: PURPLE_SOFT, color: INK_SOFT, fontSize: 10 }}>
                <strong style={{ color: PURPLE }}>Root Cause &amp; Impact Analysis:</strong> Pending post-audit triage (0 of {findings.length} evaluated)
              </div>
            </div>
          </div>
        ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 20, padding: "14px 36px 0", alignItems: "start" }}>
        <div>
          <SectionHeading>Findings by timeline</SectionHeading>
          <table className="rr-table rr-compact">
            <thead>
              <tr>
                <th>Timeline</th>
                <th style={{ textAlign: "right" }}>Findings</th>
                <th style={{ textAlign: "right" }}>Share</th>
              </tr>
            </thead>
            <tbody>
              {TIMELINES.map((t) => (
                <tr key={t}>
                  <td style={{ fontWeight: 600, color: TIMELINE_COLOR[t] }}>{t}</td>
                  <td style={{ textAlign: "right" }}>{byTimeline.counts[t]}</td>
                  <td style={{ textAlign: "right" }}>
                    {findings.length ? Math.round((byTimeline.counts[t] / findings.length) * 100) : 0}%
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ fontStyle: "italic", color: INK_SOFT }}>Not yet set</td>
                <td style={{ textAlign: "right" }}>{byTimeline.notSet}</td>
                <td style={{ textAlign: "right" }}>
                  {findings.length ? Math.round((byTimeline.notSet / findings.length) * 100) : 0}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* ROOT CAUSE / IMPACT DISTRIBUTION — side by side, counted with the
            SAME countByMultiSelect every other roll-up in this app uses
            ("one finding with 2 categories counts once in each"). */}
        {categorised === 0 ? (
          <div style={{ gridColumn: "span 2" }}>
            <div
              className="rr-card"
              style={{ display: "inline-block", padding: "6px 14px", borderRadius: 999, background: PURPLE_SOFT, color: INK_SOFT, fontSize: 11 }}
            >
              <strong style={{ color: PURPLE }}>Root Cause &amp; Impact Analysis:</strong> Pending post-audit triage (0 of {findings.length} evaluated)
            </div>
          </div>
        ) : (
        <>
          <div>
            <SectionHeading>By root cause</SectionHeading>
            <table className="rr-table rr-compact">
              <thead>
                <tr>
                  <th>Category</th>
                  <th style={{ textAlign: "right" }}>Findings</th>
                </tr>
              </thead>
              <tbody>
                {[...ROOT_CAUSES, ...LEGACY_ROOT_CAUSES.filter((c) => (rootCauseCounts[c] ?? 0) > 0)].map((c) => (
                  <tr key={c}>
                    <td>{c}</td>
                    <td style={{ textAlign: "right" }}>{rootCauseCounts[c] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <SectionHeading>By impact area</SectionHeading>
            <table className="rr-table rr-compact">
              <thead>
                <tr>
                  <th>Area</th>
                  <th style={{ textAlign: "right" }}>Findings</th>
                </tr>
              </thead>
              <tbody>
                {IMPACT_AREAS.map((a) => (
                  <tr key={a}>
                    <td>{a}</td>
                    <td style={{ textAlign: "right" }}>{impactCounts[a] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
        )}
        </div>
        )}

        <PriorSummary previous={previous} />

        {/* ON PAGE ONE (Sarel, 6 Dec 2026). STATUS NOTICE AND COPYRIGHT — Sarel, 26 Nov 2026: "add a
            detailed clause of copyright and that this is an interim system
            generated report... to cover us". Wording is drafted for him to
            have his legal advisers confirm. */}
        <div
          className="rr-card"
          style={{ margin: "8px 36px 0", padding: "8px 12px", border: `1px solid ${LINE}`, borderRadius: 8, background: PURPLE_SOFT, fontSize: 8, lineHeight: 1.3, color: INK, columnCount: 2, columnGap: 16 }}
        >
          <div style={{ fontWeight: 700, color: PURPLE, marginBottom: 4, columnSpan: "all" }}>Copyright and limitations</div>
          {statusFor(approval) !== "Final" && (
          <p style={{ margin: "0 0 4px" }}>
            <strong>Status of this report.</strong> This audit report is system-generated and is updated as the audit progresses. It is based only on the
            information, records, evidence and observations available to the audit team at the time of generation
            ({localDate(Date.now())}). Each issue supersedes the one before it. Findings, ratings, root causes, impacts, timelines, action plans and statuses may be incomplete and
            may be updated, corrected or withdrawn as new information becomes available. A blank field means not yet
            captured, not a decision.
          </p>
          )}
          <p style={{ margin: "0 0 4px" }}>
            <strong>No warranty or reliance.</strong> The content is provided in good faith for information only. No
            representation or warranty, express or implied, is given as to its completeness or accuracy, and it must not
            be treated as a certificate of compliance, a safety clearance or professional advice. To the fullest extent
            permitted by law, the authors and their employers accept no liability for loss or damage arising from
            reliance on this report. Decisions affecting safety or operations should be confirmed against the
            current records and the latest issued revision. Nothing here amends the contract or any contractual notice, rating or
            instruction.
          </p>
          <p style={{ margin: 0 }}>
            <strong>Copyright.</strong> &copy; {new Date().getFullYear()} the audit team and their employers. All rights
            reserved. The report is confidential and is issued solely to the intended recipient for this project. It
            may not be copied, reproduced, published or disclosed to a third party, in whole or in part, without prior
            written consent. Third-party material referred to (including ACSA procedures and ICAO documents) remains
            the property of its owners.
          </p>
        </div>

        {/* PAGE ONE is the dashboard and the copyright notice; the detail starts on
            page two (Sarel, 7 Dec 2026). */}
        <div className="rr-newpage" aria-hidden="true" style={{ height: 0 }} />
        {/* GENERAL COMMENTS (Sarel, 9 Dec 2026): first on page two, apart from the
            detailed tables, because they are addressed separately. */}
        <div data-testid="report-general-comments" style={{ padding: "24px 36px 0" }}>
          <SectionHeading id="sec-general">General comments &middot; {generalList.length} in {discipline}</SectionHeading>
          <p style={{ fontSize: 10.5, color: INK_SOFT, margin: "0 0 8px" }}>
            Comments and findings on the discipline or on an asset system as a whole, not tied to one audit check. They are counted in the figures on page one and are not repeated in the tables that follow.
          </p>
          {generalList.length === 0 ? (
            <p style={{ fontSize: 12, color: INK_SOFT }}>No general comments were raised on this discipline or its asset systems this visit.</p>
          ) : (
            <>
              {findingsTable(generalList, [
                ...(generalByDiscipline.length > 0 ? [{ label: `On the discipline (${discipline})`, list: generalByDiscipline }] : []),
                ...generalSystems.map(([system, list]) => ({ label: system, list })),
              ])}
            </>
          )}
        </div>
        {safetyList.length > 0 && (
          <TaggedList title="Immediate safety concerns" list={safetyList} responses={responses} requirementOf={requirementOf} checkOf={checkOf} />
        )}
        {criticalList.length > 0 && (
          <TaggedList title="Critical items to attend to" list={criticalList} responses={responses} requirementOf={requirementOf} checkOf={checkOf} />
        )}

        {/* CONTENTS: what the report holds and where, with live counts. */}
        <nav data-testid="report-contents" style={{ padding: "18px 36px 0", fontSize: 10.5 }}>
          <SectionHeading>Contents</SectionHeading>
          <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexWrap: "wrap", gap: "2px 18px", lineHeight: 1.6 }}>
            {[
              ["sec-general", `General comments (${generalList.length})`],
              ["sec-evreq", `Evidence requested (${evidenceForDiscipline.length})`],
              ["sec-quick", `Quick wins (${quickWins.length})`],
              ["sec-nc", `Non-compliances (${ncList.length})`],
              evList.length > 0 ? ["sec-ev", `Requires evidence to verify (${evList.length})`] : null,
              ["sec-obs", `Observations (${obsList.length})`],
              withCompliant ? ["sec-compliant", `Compliant notes (${compliantList.length})`] : null,
              previous.length > 0 ? ["sec-prev", `Previous open findings (${previous.length})`] : null,
              photoAnnexure && annexureItems.length > 0 ? ["sec-annexure", `Photographic annexure (${annexureItems.length})`] : null,
            ]
              .filter((x): x is string[] => !!x)
              .map(([id, label]) => (
                <li key={id}><a href={`#${id}`} style={{ color: PURPLE }}>{label}</a></li>
              ))}
          </ol>
        </nav>

        {/* EVIDENCE REQUESTED — Sarel: "have a section that lists the
            evidence that's requested." Status reads TRACKING_LABEL off the
            SAME trackingStage() the real Evidence tab uses, never a second
            status vocabulary invented for this report. */}
        <div style={{ padding: "24px 36px 0" }}>
          <SectionHeading id="sec-evreq">Evidence requested &middot; {evidenceForDiscipline.length} in {discipline}</SectionHeading>
          {evidenceForDiscipline.length === 0 ? (
            <p style={{ fontSize: 12, color: INK_SOFT }}>Nothing requested from the airport against this discipline yet.</p>
          ) : (
            <table className="rr-table">
              <thead>
                <tr>
                  <th style={{ width: "10%" }}>Ref</th>
                  <th style={{ width: "26%" }}>What&rsquo;s needed</th>
                  <th style={{ width: "14%" }}>Asset system</th>
                  <th style={{ width: "14%" }}>Status</th>
                  <th style={{ width: "36%" }}>Evidence feedback</th>
                </tr>
              </thead>
              <tbody>
                {evidenceForDiscipline.map((e) => (
                  <tr key={e.id}>
                    <RefCell value={evidenceRef(e, evidenceDisciplineOf(e))} />
                    <td><ListText text={scrubCodes(e.title || "") || "Evidence item"} /></td>
                    <td>{e.system || "General"}</td>
                    <td style={{ fontWeight: 600 }}>{TRACKING_LABEL[trackingStage(e)]}</td>
                    <td>{evidenceFeedback(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* QUICK WINS — IMMEDIATE ACTION ITEMS. Sarel: "list of specifically
            the quick wins or immediate action items" — its own highlighted
            table (the amber header/row tint, rr-amber), not merely a filter
            of the full list below, as a short action list (the full
            finding sits once, in the tables below, and each ref links to it). */}
        <div style={{ padding: "24px 36px 0" }}>
          <SectionHeading id="sec-quick">Quick wins &mdash; immediate action items &middot; {quickWins.length}</SectionHeading>
          {quickWins.length === 0 ? (
            <p style={{ fontSize: 12, color: INK_SOFT }}>{assessment(findings).timeframeNotSet > 0 ? `No finding is marked Immediate yet, but ${assessment(findings).timeframeNotSet} of ${findings.length} have no timeframe, so urgency is not assessed.` : `Nothing marked Immediate in ${discipline} this visit.`}</p>
          ) : (
            <table className="rr-table rr-amber">
              <thead>
                <tr>
                  <th style={{ width: "10%" }}>Ref</th>
                  <th style={{ width: quickWins.some((f) => f.actionPlan?.trim()) ? "15%" : "30%" }}>Asset system</th>
                  <th style={{ width: "60%" }}>Finding</th>
                  {quickWins.some((f) => f.actionPlan?.trim()) && <th style={{ width: "15%" }}>Action plan</th>}
                </tr>
              </thead>
              <tbody>
                {quickWins.map((f) => (
                  <tr key={f.id}>
                    <RefCell value={findingRef(f)} link={`f-${f.id}`} />
                    <td style={{ fontWeight: 600 }}>{f.system || "General"}</td>
                    <td>{briefOf(findingText(f, responses, requirementOf), 140)} <span style={{ color: INK_SOFT }}>(detail below)</span></td>
                    {quickWins.some((x) => x.actionPlan?.trim()) && (
                      <td className="rr-plan" style={{ color: f.actionPlan?.trim() ? INK : INK_SOFT }}>
                        {f.actionPlan?.trim() || "\u2014"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* FULL FINDINGS LIST — Sarel: "full list of all findings,
            information, photos." Every finding, sorted by asset system then
            id (the table's own default order), now with the finding's own
            photographs shown inline rather than only counted. */}
        <div style={{ padding: "24px 36px 0" }}>
          <SectionHeading id="sec-nc">Non-compliances &middot; {ncList.length} in {discipline}</SectionHeading>
          {ncList.length === 0 ? (
            <p style={{ fontSize: 12, color: INK_SOFT }}>No non-compliances raised against this discipline this visit.</p>
          ) : (
            findingsTable(ncList)
          )}
        </div>

        {evList.length > 0 && (
          <div style={{ padding: "24px 36px 0" }}>
            <SectionHeading id="sec-ev">Requires evidence to verify &middot; {evList.length} in {discipline}</SectionHeading>
            <p style={{ fontSize: 10.5, color: INK_SOFT, margin: "0 0 8px" }}>
              Reported to the audit team as in place. Nothing has been sighted yet, so these are not findings: each becomes compliant or a finding once the evidence is received.
            </p>
            {evidenceFindingsTable(evList)}
          </div>
        )}

        <div style={{ padding: "24px 36px 0" }}>
          <SectionHeading id="sec-obs">Observations &middot; {obsList.length} in {discipline}</SectionHeading>
          {obsList.length === 0 ? (
            <p style={{ fontSize: 12, color: INK_SOFT }}>No observations raised against this discipline this visit.</p>
          ) : (
            findingsTable(obsList)
          )}
        </div>

        {withCompliant && (
          <div style={{ padding: "24px 36px 0" }}>
            <SectionHeading id="sec-compliant">Compliant notes &middot; {compliantList.length} in {discipline}</SectionHeading>
            <p style={{ fontSize: 10.5, color: INK_SOFT, margin: "0 0 8px" }}>
              Audit checks recorded as compliant or discussed with nothing wrong. They are not findings and are not counted in the figures on page one.
            </p>
            {compliantList.length === 0 ? (
              <p style={{ fontSize: 12, color: INK_SOFT }}>No compliant notes were recorded against this discipline this visit.</p>
            ) : (
              compliantTable(compliantList)
            )}
          </div>
        )}

        {/* The separate "Action & improvement plan" section was removed from the report
            (Sarel, 1 Dec 2026). The plan is still captured per finding and is still
            shown in the findings tables above, where one has been written. */}

        {/* PREVIOUS OPEN FINDINGS — Sarel, 26 Nov 2026: "the report should
            also show previous open findings and their new status and
            comments". */}
        <div style={{ padding: "24px 36px 0" }}>
          {previous.length === 0 ? (
            <p style={{ fontSize: 10.5, color: INK_SOFT, margin: 0 }}>
              <strong>Previous open findings:</strong> none from earlier audits were open for {discipline}.
            </p>
          ) : (
            <>
            <SectionHeading id="sec-prev">Previous open findings &mdash; status update &middot; {previous.length}</SectionHeading>
            <table className="rr-table">
              <thead>
                <tr>
                  <th style={{ width: "10%" }}>Ref</th>
                  <th style={{ width: "13%" }}>Asset system</th>
                  <th style={{ width: "9%" }}>Raised</th>
                  <th style={{ width: "25%" }}>Original finding</th>
                  <th style={{ width: "12%" }}>Rating</th>
                  <th style={{ width: "12%" }}>Status now</th>
                  <th style={{ width: "19%" }}>Comments</th>
                </tr>
              </thead>
              <tbody>
                {previous.map((r) => (
                  <tr key={r.key}>
                    <RefCell value={r.ref} />
                    <td style={{ fontWeight: 600 }}>{r.system || "General"}</td>
                    <td>{r.raisedAt}</td>
                    <td>{scrubCodes(r.finding)}</td>
                    <td>{r.rating}</td>
                    <td style={{ fontWeight: 600, color: r.status === "Closed" ? "#1B7F4B" : r.status === "Not yet verified" ? INK_SOFT : "#B3261E" }}>
                      {r.status}
                    </td>
                    <td>{r.comments.length ? scrubCodes(r.comments.join(" \u2022 ")) : "\u2014"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </>
          )}
        </div>

        <p style={{ padding: "24px 36px 0", fontSize: 10, color: INK_SOFT, borderTop: `1px solid ${LINE}`, marginTop: 20, paddingTop: 14 }}>
          This report was generated by Squawk from the Risk &amp; Root Cause register and is scoped to {discipline}. Where the
          Timeline, Root Cause, Impact or Action Plan is blank, that item has not yet been assessed or completed and should
          not be read as a determination. The live, editable record from which this report was produced is maintained on the
          Review page.
        </p>

        {/* PHOTOGRAPHIC ANNEXURE — only when the user ticks "Include
            Photographic Annexure". A 2-up grid at the very end, full-size
            images, "Figure N: Asset system - summary". */}
        {photoAnnexure && annexureItems.length > 0 && (
          <div className="rr-annexure" style={{ padding: "24px 36px 24px" }}>
            <SectionHeading id="sec-annexure">Photographic annexure &middot; {annexureItems.length}</SectionHeading>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              {(() => {
                /* The same note under several photographs of one finding is written out once;
                   the later photographs say which figure carries it. */
                const seen = new Map<string, number>();
                return annexureItems.map((x) => {
                  const n = figureNo.get(x.a.id) ?? 0;
                  const key = `${x.f.id}|${(x.a.caption?.trim() || x.brief).trim()}`;
                  const first = seen.get(key);
                  if (first === undefined) seen.set(key, n);
                  return <AnnexureFigure key={x.a.id} attachment={x.a} n={n} system={x.f.system} brief={x.brief} entityCode={entityCode} visitId={visitId} where={x.where} sameAs={first} />;
                });
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
