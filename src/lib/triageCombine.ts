/* TRIAGE — ONE ROW PER AUDIT CHECK.
 *
 * Sarel, 30 Nov 2026: "When we get to the triage stage, we might have a
 * comment or note or issue from the audit check stage, the evidence review, as
 * well as the walkabout. All those need to be, if it's linked to a specific
 * audit check, merged together into one row … and a general item for an asset
 * system must not fall in."
 *
 * So this groups ONLY by audit check. A finding with no checkId (a general item
 * for an asset system) is never touched. For a check, the sources are:
 *   - the Findings raised against it (quick issues, Details…, walk, evidence);
 *   - the check's own notes, but only when they describe a problem
 *     (observation while NC/NV, the walkabout note while the walk or site
 *     inspection is NC/NV, the evidence notes while evidence is missing or
 *     not enough) — a note saying "MOC in place" on a compliant check is
 *     context, not an issue, and does not become a row;
 *   - evidence items linked to it that were declared unavailable or
 *     insufficient, with the reason given.
 *
 * Pure: it only PLANS. The store applies a plan (combineByCheck) and the plan
 * is idempotent — notes already folded in are remembered by key and never put
 * back, so running it twice changes nothing. */

import type { EvidenceItem, Finding, Response } from "@/lib/types";

export type NoteStage = "check" | "evidence" | "walk";

export const STAGE_LABEL: Record<NoteStage, string> = {
  check: "Audit check",
  evidence: "Evidence review",
  walk: "Walkabout",
};

const STAGE_ORDER: NoteStage[] = ["check", "evidence", "walk"];

export interface StageNote {
  stage: NoteStage;
  text: string;
  key: string;
}

export interface CombinePlan {
  checkId: string;
  /** The finding that survives; null when the check has notes but no finding
   *  yet (a new one is created to carry them). */
  keep: string | null;
  absorb: string[];
  /** Notes from the check's own response / evidence items being folded in. */
  add: StageNote[];
  title: string;
  description: string;
  stages: NoteStage[];
  keys: string[];
  discipline: string;
  system: string;
}

const bad = (c: unknown) => c === "NC" || c === "NV" || c === "OBS";
const clean = (s: string | undefined | null) => (s ?? "").trim();
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const keyOf = (stage: NoteStage, text: string) => `${stage}|${norm(text).slice(0, 240)}`;

/** Which stage a finding came from. Explicit when its photographs were all
 *  tagged to the walk; a Requires-evidence finding is the evidence review's;
 *  everything else was raised on the audit check. */
export function stageOfFinding(f: Finding): NoteStage {
  const att = f.attachments ?? [];
  if (att.length > 0 && att.every((a) => a.channel === "walk")) return "walk";
  if (f.findingType === "needs-evidence") return "evidence";
  return "check";
}

/** The check's own notes that describe a problem, by stage. */
export function stageNotesFor(r: Response | undefined, evidence: EvidenceItem[]): StageNote[] {
  const out: StageNote[] = [];
  const add = (stage: NoteStage, text: string) => {
    const t = clean(text);
    if (t) out.push({ stage, text: t, key: keyOf(stage, t) });
  };
  if (r) {
    if (bad(r.compliance)) add("check", r.observation);
    if (bad(r.fieldCompliance) || bad(r.siteInspection)) add("walk", r.fieldObservation ?? "");
    if (r.evidenceStatus === "specificNotAvailable") add("evidence", r.evidenceStatusNote);
    if (r.evidencePending || r.evidenceStatus === "toBeProvided") add("evidence", r.evidencePendingNote);
    if (bad(r.evidenceVerdict)) add("evidence", r.evidenceProves);
  }
  for (const e of evidence) {
    const why = e.insufficientAt ? clean(e.insufficientReason) : e.unavailableAt ? clean(e.unavailableReason) : "";
    if (why) add("evidence", `${e.title || e.id}: ${why}`);
  }
  return out;
}

export function planCombine(input: {
  findings: Finding[];
  responses: Record<string, Response> | Map<string, Response>;
  evidence: EvidenceItem[];
  /** Check-points this screen may touch (discipline/system for a new row). */
  checkInfo: (checkId: string) => { discipline: string; system: string } | null;
  skip?: Set<string>;
}): CombinePlan[] {
  const resp = (id: string) => (input.responses instanceof Map ? input.responses.get(id) : input.responses[id]);
  const live = input.findings.filter((f) => !f.deletedAt && f.checkId);
  const byCheck = new Map<string, Finding[]>();
  for (const f of live) byCheck.set(f.checkId as string, [...(byCheck.get(f.checkId as string) ?? []), f]);
  const evByCheck = new Map<string, EvidenceItem[]>();
  for (const e of input.evidence) for (const c of e.checkIds ?? []) evByCheck.set(c, [...(evByCheck.get(c) ?? []), e]);

  const ids = new Set<string>([...byCheck.keys(), ...evByCheck.keys(), ...Object.keys(input.responses instanceof Map ? Object.fromEntries(input.responses) : input.responses)]);
  const plans: CombinePlan[] = [];
  for (const checkId of ids) {
    if (input.skip?.has(checkId)) continue;
    const fs = (byCheck.get(checkId) ?? []).slice().sort((a, b) => a.createdAt - b.createdAt);
    const had = new Set(fs.flatMap((f) => f.combinedNoteKeys ?? []));
    const notes = stageNotesFor(resp(checkId), evByCheck.get(checkId) ?? []).filter((n) => !had.has(n.key));
    if (fs.length <= 1 && notes.length === 0) continue;
    const info = input.checkInfo(checkId);
    if (!info && fs.length === 0) continue;

    /* Survivor: the earliest finding that already carries a classification,
       else simply the earliest. */
    const keep = fs.find((f) => f.findingType) ?? fs[0] ?? null;
    const others = fs.filter((f) => f !== keep);
    const entries: { stage: NoteStage; text: string }[] = [];
    const seen = new Set<string>();
    const push = (stage: NoteStage, text: string) => {
      const t = clean(text);
      if (!t || seen.has(norm(t))) return;
      seen.add(norm(t));
      entries.push({ stage, text: t });
    };
    const alreadyLabelled = !!keep && (keep.stages?.length ?? 0) > 0;
    if (keep) {
      const base = clean(keep.description) || clean(keep.title);
      if (alreadyLabelled) {
        /* Its description is already "Label: text" lines; keep it whole. */
        for (const line of base.split("\n")) seen.add(norm(line.replace(/^[A-Za-z ]+: /, "")));
      } else push(stageOfFinding(keep), base);
    }
    for (const f of others) push(stageOfFinding(f), clean(f.description) || clean(f.title));
    for (const n of notes) push(n.stage, n.text);

    const stages = [...new Set<NoteStage>([...(keep?.stages ?? []), ...entries.map((e) => e.stage)])].sort(
      (a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b),
    );
    /* Labels only help when more than one stage is speaking. */
    const single = !alreadyLabelled && stages.length === 1;
    const lines = entries.map((e) => (single ? e.text : `${STAGE_LABEL[e.stage]}: ${e.text}`));
    const description = alreadyLabelled
      ? [clean(keep?.description) || clean(keep?.title), ...lines].filter(Boolean).join("\n")
      : lines.join("\n");
    if (keep && others.length === 0 && description === clean(keep.description) && notes.length === 0) continue;

    plans.push({
      checkId,
      keep: keep?.id ?? null,
      absorb: others.map((f) => f.id),
      add: notes,
      title: keep?.title || (entries[0]?.text ?? "").slice(0, 90),
      description,
      stages,
      keys: [...(keep?.combinedNoteKeys ?? []), ...notes.map((n) => n.key)],
      discipline: keep?.discipline ?? info?.discipline ?? "",
      system: keep?.system ?? info?.system ?? "",
    });
  }
  return plans;
}

/* ------------------------------------------------------------------------
 * PULL IN THE OTHER NOTES — Sarel, 30 Nov 2026: "allow pulling in all audit
 * checks and other notes; if it is an internal note then tag the note as
 * internal and compliant so that we can review and clean it up in triage but
 * it does not go into a report."
 *
 * Everything planCombine leaves alone — each check's internal note, and the
 * desk / walkabout / evidence notes on checks that are NOT a problem — becomes
 * ONE "Compliant" row per check (findingType "compliant", internalOnly), so it
 * can be read and tidied in Triage but is never an issue, never in a report,
 * never synced as a finding. Idempotent by key, like planCombine. */

export type CheckState = "discussed" | "internal" | "na" | "nc" | "evidence" | "none";

export const CHECK_STATE_LABEL: Record<CheckState, string> = {
  discussed: "Discussed – no issues",
  internal: "Internal note",
  na: "Not applicable",
  nc: "Non-compliance – no issue raised yet",
  evidence: "Requires evidence to verify",
  none: "Nothing recorded",
};

export interface PullPlan {
  checkId: string;
  keep: string | null;
  notes: { label: string; text: string; key: string }[];
  title: string;
  description: string;
  keys: string[];
  discipline: string;
  system: string;
  /** Where the check stands, read from what was recorded — never written back
   *  to the check: an internal note does NOT set compliance. */
  state: CheckState;
  /** A check marked Non-compliance with no issue raised is a REAL non-compliance, so its
   *  row is made one (and goes in the report) instead of an internal "Compliant" row
   *  (Sarel, 1 Dec 2026). True for a new row, and once for an older internal row made
   *  before this rule. */
  asNc: boolean;
}

/** EVERY AUDIT CHECK GETS A ROW (Sarel, 30 Nov 2026: "triage should show all
 *  audit checks no matter what was recorded"). With `checks` given, each
 *  check not marked Non-compliance (those are real issues and already have
 *  their own rows) gets one internal Compliant row, whether or not anybody
 *  wrote a note on it:
 *   - Discussed – no issues (compliance "C", desk or walk) → compliant, with
 *     whatever notes were captured;
 *   - only an internal note captured → tagged "Internal note", compliance
 *     left unset;
 *   - Not applicable → tagged as such;
 *   - nothing at all → "Nothing recorded", so the gap is visible.
 *  Without `checks` (older callers) only checks that have notes are visited. */
export function planPullIn(input: {
  /** The compliant findings that already exist for this visit. */
  compliant: Finding[];
  responses: Record<string, Response>;
  checkInfo: (checkId: string) => { discipline: string; system: string } | null;
  checks?: { id: string; discipline: string; system: string; label: string }[];
  /** Audit checks that already have an issue row (any type) — a Non-compliance
   *  check with one is shown by that row; one WITHOUT gets its own row here so
   *  no audit check is ever missing from triage. */
  hasIssue?: (checkId: string) => boolean;
}): PullPlan[] {
  const byCheck = new Map<string, Finding>();
  for (const f of input.compliant) if (f.checkId && !byCheck.has(f.checkId)) byCheck.set(f.checkId, f);
  const plans: PullPlan[] = [];
  const visit: { id: string; label: string; info: { discipline: string; system: string } | null }[] = input.checks
    ? input.checks.map((c) => ({ id: c.id, label: c.label, info: { discipline: c.discipline, system: c.system } }))
    : Object.keys(input.responses).map((id) => ({ id, label: "", info: input.checkInfo(id) }));
  for (const { id: checkId, label, info } of visit) {
    if (!info) continue;
    const r = input.responses[checkId];
    const found: { label: string; text: string }[] = [];
    const add = (lab: string, text: string | undefined) => {
      const t = clean(text);
      if (t) found.push({ label: lab, text: t });
    };
    /* A problem note (Non-compliance / Requires evidence) is left to the issue
       row that carries it — but ONLY when there is one. With no issue row for
       the check, the note would reach triage nowhere (a walkabout "Non-
       compliant" plus its note was lost exactly this way), so it comes in here. */
    const issueRow = input.checks ? (input.hasIssue?.(checkId) ?? false) : true;
    if (r) {
      add("Internal note", r.internalNote);
      if (!issueRow || !bad(r.compliance)) add("Audit check", r.observation);
      if (!issueRow || !(bad(r.fieldCompliance) || bad(r.siteInspection))) add("Walkabout", r.fieldObservation);
      if (!issueRow || !bad(r.evidenceVerdict)) add("Evidence review", r.evidenceProves);
    }
    const state: CheckState =
      r?.compliance === "NC" || r?.fieldCompliance === "NC" || r?.siteInspection === "NC"
        ? "nc"
        : r?.compliance === "NV" || r?.fieldCompliance === "NV" || r?.evidenceVerdict === "NV"
          ? "evidence"
          : r?.compliance === "C" || r?.fieldCompliance === "C" || r?.compliance === "OBS" || r?.fieldCompliance === "OBS" || r?.siteInspection === "OBS"
            ? "discussed"
            : r?.compliance === "N/A"
              ? "na"
              : clean(r?.internalNote)
                ? "internal"
                : "none";
    if (!input.checks && found.length === 0) continue;
    if ((state === "nc" || state === "evidence") && issueRow && input.checks && found.length === 0) continue;
    const keep = byCheck.get(checkId) ?? null;
    const had = new Set(keep?.combinedNoteKeys ?? []);
    const notes = found
      .map((n) => ({ ...n, key: `pull|${n.label}|${norm(n.text).slice(0, 240)}` }))
      .filter((n) => !had.has(n.key));
    /* A real Non-compliance row is made ONLY when the check has no issue row.
       With one, this plan used to say asNc anyway (keep is the COMPLIANT row,
       and there is none), so every pass created a fresh Non-compliance row for
       the check, Triage merged it into the issue row, and the next pass made
       another: 2,483 merged-away copies and a 14 MB store on ORTIA by 3 Dec
       2026, which is what ran Chrome out of memory. */
    const asNc = state === "nc" && !issueRow && (!keep || (keep.findingType === "compliant" && !keep.ncMigrated && !keep.typeLocked));
    if (keep && notes.length === 0 && !asNc && (!input.checks || keep.checkState === state || keep.typeLocked)) continue;
    const lines = notes.map((n) => `${n.label}: ${n.text}`);
    const description = [clean(keep?.description), ...lines].filter(Boolean).join("\n");
    plans.push({
      checkId,
      keep: keep?.id ?? null,
      notes,
      title: keep?.title || label || notes[0]?.text.slice(0, 90) || checkId,
      description,
      keys: [...(keep?.combinedNoteKeys ?? []), ...notes.map((n) => n.key)],
      discipline: info.discipline,
      system: info.system,
      state,
      asNc,
    });
  }
  return plans;
}

/** THE COMPLIANCE OPTIONS A TRIAGE ROW CAN HAVE — read from the row itself, so
 *  the filter always agrees with the Type column beside it (Sarel, 30 Nov
 *  2026: filtering Compliant showed Non-compliance rows, because it had read
 *  the audit check's own desk verdict instead of the row). */
export type RowCompliance = "compliant" | "non-compliant" | "observation" | "evidence" | "na" | "notset";

export const ROW_COMPLIANCE_LABEL: Record<RowCompliance, string> = {
  compliant: "Compliant",
  "non-compliant": "Non-compliant",
  observation: "Observation",
  evidence: "Requires evidence",
  na: "N/A",
  notset: "Not set",
};

export function rowCompliance(f: Pick<Finding, "findingType" | "checkState">): RowCompliance {
  const t = f.findingType ?? "non-compliance";
  if (t === "non-compliance") return "non-compliant";
  if (t === "observation") return "observation";
  if (t === "needs-evidence") return "evidence";
  if (f.checkState === "nc") return "non-compliant";
  if (f.checkState === "evidence") return "evidence";
  return f.checkState === "discussed" ? "compliant" : f.checkState === "na" ? "na" : "notset";
}
