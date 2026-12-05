/** NOTES THAT ONLY RECORD WHAT AN INTERVIEWEE SAID.
 *
 *  Sarel, 5 Dec 2026, reviewing the ORTIA Civil report: 47 of its 57
 *  "non-compliances" were "Interviewee reports X is done, aligned with Policy"
 *  followed by the records to ask for. Nothing was sighted and no defect was
 *  recorded, so they are claims waiting for evidence, and the rule he gave is
 *  "if something still needs evidence it is reported as Requires evidence to
 *  verify, not as a non-compliance".
 *
 *  Pure text rules, shared by the AI cleanup (which then does not depend on the
 *  model noticing) and the report. */

/** The note opens as an interviewee's statement. */
export function isInterviewClaim(text: string): boolean {
  return /^\s*(?:the\s+)?interviewee\s+(?:reports?|states?|said|says|confirms?|advises|explains?|notes?)\b/i.test(text);
}

/** The note adds a stated gap or a note about a conflict or an unknown
 *  ("Gap: testing twice a year is below clause 4.6.3"). Those may be real
 *  departures, so they are left to the judgement of the reviewer or the model. */
export function hasStatedGapOrNote(text: string): boolean {
  return /\b(?:gap|note)\s*:/i.test(text);
}

/** Something the auditor saw: the walk or a photograph. Not a claim. */
export function hasSightedObservation(text: string): boolean {
  return /\bwalkabout\s*:|\bseen on the walk\b|\bphotos?\s+(?:confirm|show)|\baudit check\s*:|\(\s*from the photograph\s*\)|\bfrom the photograph\b/i.test(text);
}

/** A note that records a sighting or states a gap is not waiting for evidence
 *  on its own say-so: a model rating it "needs-evidence" is not applied
 *  automatically, the row stays flagged for the reviewer to decide. */
export function recordsSightingOrGap(text: string): boolean {
  return hasSightedObservation(text) || hasStatedGapOrNote(text);
}

/** An interview claim with nothing sighted and no gap stated: it needs evidence. */
export function isUnverifiedClaim(text: string): boolean {
  return isInterviewClaim(text) && !hasStatedGapOrNote(text) && !hasSightedObservation(text);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A heading that ends "… — <the evidence to ask for>, clipped" while the note
 *  beneath it holds the same evidence request in full prints it twice, the
 *  first copy cut off mid-sentence ("… for the I."). Returns the heading without
 *  that repeated, clipped tail; anything that is not a repeat is left alone. */
export function stripRepeatedTail(lead: string, note: string): string {
  if (!lead || !note) return lead;
  const at = lead.lastIndexOf(" — ");
  if (at < 0) return lead;
  const tail = norm(lead.slice(at + 3));
  const words = tail.split(" ");
  words.pop(); // the last word may be the clipped one
  const stem = words.join(" ");
  if (stem.length < 20) return lead;
  return norm(note).startsWith(stem) ? lead.slice(0, at).trim() : lead;
}

/** A finding raised from a walk item is titled "Seen on the walk" and carries
 *  the real comment in its description. As a heading in the report it says
 *  nothing (Sarel, 5 Dec 2026: "just add the comments, not the heading"). */
export function isWalkHeading(title: string | null | undefined): boolean {
  return /^\s*seen on the walk\s*\.?\s*$/i.test(title ?? "");
}

/** A note that holds BOTH an interviewee's claim and something the auditor
 *  saw or a stated gap ("Interviewee reports X is done. Audit check: crack seen
 *  (from the photograph)"). The claim still needs evidence; the sighting is its
 *  own finding. Returns the two parts, or null when the note is not mixed. */
export function splitMixedNote(text: string): { claim: string; sighted: string } | null {
  if (!isInterviewClaim(text)) return null;
  const m = /\b(?:walkabout\s*:|audit check\s*:|gap\s*:|note\s*:|seen on the walk\b|photos?\s+(?:confirm|show))/i.exec(text);
  if (!m || m.index === 0) return null;
  const claim = text.slice(0, m.index).replace(/[\s\u2014\-.;:]+$/, "").trim();
  const sighted = text.slice(m.index).trim();
  if (claim.length < 20 || sighted.length < 15) return null;
  return { claim: /[.!?]$/.test(claim) ? claim : claim + ".", sighted };
}
