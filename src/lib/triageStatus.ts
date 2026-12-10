import type { Compliance, EvidenceStatus, Response } from "./types";

/** Status of one channel (interview, evidence, inspection) for a check, as a
 *  colour tone and a plain label. Shown as coloured icons on each Triage row
 *  (Sarel, 26 Nov 2026). Read-only: derived from the response, never stored. */
export type Tone = "good" | "warn" | "na" | "none";
// "bad" is gone on purpose: these icons show progress, never compliance.
export interface ChannelStatus {
  tone: Tone;
  label: string;
}

const NONE: ChannelStatus = { tone: "none", label: "not done yet" };

/* PROGRESS, NOT COMPLIANCE (Sarel, 1 Dec 2026): "the idea of the icons is to
   show if audit check discussion was done, if evidence was requested /
   received / assessed and if anything was picked up on the walk inspections,
   not to indicate the compliance but to indicate the progress on the audit."
   So there is no red here at all: green = that step of the audit is done,
   amber = under way, grey = not applicable, pale = not started. What the step
   FOUND lives in the Type column. Each icon reads the same fields the check
   screen's own Interview / Evidence / Walk row writes, so tapping a button
   there is what moves the icon. */

const isSet = (c: Compliance | null | undefined) => c === "C" || c === "NC" || c === "NV" || c === "OBS";

/** Interview: was the audit check discussed? Done is the ✓ on the check, or any
 *  verdict recorded for it (answering the check means it was discussed). */
export function interviewStatus(r?: Response): ChannelStatus {
  if (r?.interviewNA || r?.compliance === "N/A") return { tone: "na", label: "Interview: not applicable" };
  if (r?.interviewDone || isSet(r?.compliance)) return { tone: "good", label: "Interview: discussed" };
  return { tone: "none", label: "Interview: not discussed yet" };
}

/** Walk: was the inspection done, and did it pick anything up? */
export function inspectionStatus(r?: Response): ChannelStatus {
  if (r?.walkNA) return { tone: "na", label: "Walk: not applicable" };
  const verdict = r?.siteInspection ?? r?.fieldCompliance;
  const note = (r?.fieldObservation ?? "").trim();
  const pickedUp = verdict === "NC" || verdict === "NV" || verdict === "OBS" || !!note;
  if (r?.fieldDoneAt || isSet(verdict) || note)
    return { tone: "good", label: pickedUp ? "Walk: done, something picked up" : "Walk: done, nothing picked up" };
  return { tone: "none", label: "Walk: not done yet" };
}

const EVIDENCE_REQUEST: Record<EvidenceStatus, ChannelStatus> = {
  noneAvailable: { tone: "na", label: "Evidence: none available" },
  specificNotAvailable: { tone: "warn", label: "Evidence: requested, some not available" },
  toBeProvided: { tone: "warn", label: "Evidence: requested, not received yet" },
  providedForReview: { tone: "warn", label: "Evidence: received, not assessed yet" },
};

/** Evidence: requested → received → assessed. `stages` are trackingStage() of each
 *  evidence-register item that names this check; without them the check's own fields decide. */
export function evidenceChannelStatus(r?: Response, stages: string[] = []): ChannelStatus {
  if (r?.evidenceNA) return { tone: "na", label: "Evidence: not applicable" };
  const items = stages;
  if (items.length > 0) {
    const assessed = stages.filter((x) => x === "analysis" || x === "returned").length;
    if (assessed === items.length) return { tone: "good", label: "Evidence: assessed" };
    const received = stages.filter((x) => x === "received" || x === "uploaded" || x === "analysis" || x === "returned").length;
    if (received > 0) return { tone: "warn", label: `Evidence: ${received} of ${items.length} received, not all assessed yet` };
    return { tone: "warn", label: "Evidence: requested, not received yet" };
  }
  if (r?.evidenceVerdict && isSet(r.evidenceVerdict)) return { tone: "good", label: "Evidence: assessed" };
  if (r?.evidenceStatus) return EVIDENCE_REQUEST[r.evidenceStatus];
  if (r?.evidencePending) return { tone: "warn", label: "Evidence: requested, not received yet" };
  return { tone: "none", label: "Evidence: not requested yet" };
}

export const TONE_COLOUR: Record<Tone, string> = {
  good: "#1B7F4B",
  warn: "#B7791F",
  na: "#6B7280",
  none: "#B8B4C6",
};

export { NONE as NO_STATUS };
