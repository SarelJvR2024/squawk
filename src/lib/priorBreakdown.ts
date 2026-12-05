import type { VerificationOutcome } from "./types";

/** Previous open findings by where they stand now (Sarel, 5 Dec 2026): closed,
 *  partially closed, still open (repeat) and not verified. A finding nobody has
 *  looked at yet counts as not verified, so the four always add up to the total. */
export interface PriorBreakdown {
  total: number;
  closed: number;
  partial: number;
  open: number;
  notVerified: number;
}

export function priorBreakdown(outcomes: (VerificationOutcome | null | undefined)[]): PriorBreakdown {
  const b: PriorBreakdown = { total: outcomes.length, closed: 0, partial: 0, open: 0, notVerified: 0 };
  for (const o of outcomes) {
    if (o === "Closed") b.closed++;
    else if (o === "Partially closed") b.partial++;
    else if (o === "Open - repeat") b.open++;
    else b.notVerified++;
  }
  return b;
}
