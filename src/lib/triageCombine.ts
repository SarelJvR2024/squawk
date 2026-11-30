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

const bad = (c: unknown) => c === "NC" || c === "NV";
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
    if (bad(r.fieldCompliance) || bad(r.siteInspection) || r.compliance === "NC") add("walk", r.fieldObservation ?? "");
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
