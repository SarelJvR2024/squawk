import type { Compliance, Response } from "./types";
import { reviewCombinedCompliance } from "./review";

/* THE RESULT MODEL (Sarel, 10 Dec 2026). An audit check is tracked in THREE
   ways: the discussion (Interview), the evidence, the inspection (Walk). Each
   has two statuses: is it DONE, and what is its RESULT. A result is one of
   four words:
     Compliant      everything is as it should be
     Needs evidence something is still outstanding
     Non-compliant  a policy or procedure is not adhered to
     Observation    not perfect, not a non-compliance, but worth logging
   The check's overall result is the worst of the answered channels, in the
   order Non-compliant > Needs evidence > Observation > Compliant. It is
   DERIVED, never stored. Full rules: docs/check-results.md. */

export type ChannelKey = "interview" | "evidence" | "walk";

export const RESULT_ORDER: Compliance[] = ["C", "NV", "NC", "OBS"];

export const RESULT_LABEL: Record<Compliance, string> = {
  C: "Compliant",
  NV: "Needs evidence",
  NC: "Non-compliant",
  OBS: "Observation",
  "N/A": "Not applicable",
};

export const RESULT_SHORT: Record<Compliance, string> = {
  C: "Compliant",
  NV: "Need evidence",
  NC: "Non-compliant",
  OBS: "Observation",
  "N/A": "N/A",
};

export const RESULT_COLOR: Record<Compliance, string> = {
  C: "var(--good)",
  NV: "var(--warn)",
  NC: "var(--bad)",
  OBS: "var(--accent, #3B5BDB)",
  "N/A": "var(--ink-3)",
};

/** The inspection is ONE rating: the reviewer's site inspection wins over the walk's own. */
export function inspectionOf(r: Pick<Response, "siteInspection" | "fieldCompliance"> | undefined): Compliance | null {
  return r?.siteInspection ?? r?.fieldCompliance ?? null;
}

/** The result of each channel, N/A channels excluded (they are not answers). */
export function channelResults(r: Response | undefined): Record<ChannelKey, Compliance | null> {
  const answer = (v: Compliance | null | undefined, na: boolean | undefined) => (na || v === "N/A" ? null : (v ?? null));
  return {
    interview: answer(r?.compliance, r?.interviewNA),
    evidence: answer(r?.evidenceVerdict, r?.evidenceNA),
    walk: answer(inspectionOf(r), r?.walkNA),
  };
}

/** The check's overall result: worst of the answered channels; null when none is answered. */
export function checkOverall(r: Response | undefined): Compliance | null {
  const c = channelResults(r);
  return reviewCombinedCompliance(reviewCombinedCompliance(c.interview, c.evidence, c.walk), null, null);
}
