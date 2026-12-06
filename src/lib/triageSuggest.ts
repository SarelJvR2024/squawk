/** TRIAGE SUGGESTIONS — the AI "Clean up wording" engine, in full context.
 *
 *  Sarel, 28 Nov 2026: "the AI cleanup is not smart enough... the findings are
 *  what we observed as an issue in the context of an airport, discipline, asset
 *  system and audit check with a photo... also let it do cleanup of root cause,
 *  impact, timeline, and linking it to audit checks if not linked."
 *
 *  Three jobs live here, all pure so tests can run them without a browser or a
 *  model:
 *
 *    buildTriageContext()  everything known about one finding, as the text the
 *                          model reads (airport, discipline, asset system, the
 *                          linked check or a shortlist, the notes, the photo
 *                          captions, what is already set);
 *    shortlistChecks()     for a finding with no check, the few checks it might
 *                          belong to, so the model chooses from a short list
 *                          rather than from 324;
 *    parseTriage()         the model's JSON, validated against the app's own
 *                          vocabularies. A category the app does not have, a
 *                          check id that was not on the shortlist or a
 *                          timeline nobody defined is dropped, never applied.
 *
 *  The prompt itself is in assistPrompts.ts (the `triage` task). */

import { isUnverifiedClaim, isInterviewClaim, recordsSightingOrGap } from "./interviewClaim";
import { IMPACT_AREAS, ROOT_CAUSES, TIMELINES } from "./riskVocab";
import { checkRefOf, cleanSpeech } from "./reportText";
import { basisItems } from "./standards";
import type { CheckReference } from "./reference";
import type { Check, Finding } from "./types";

export type Confidence = "high" | "medium" | "low";

export interface TriageSuggestion {
  finding: {
    text: string;
    changed: boolean;
    kind: "observed" | "restates-check" | "confirmation" | "unverified-claim" | "too-sparse";
    basis: string;
    extracted: { cause: string; recommendation: string };
    needsAuditor: string[];
  };
  rootCauses: { category: string; reason: string; confidence: Confidence }[];
  rootCauseQuestion: string;
  impactAreas: { area: string; reason: string; confidence: Confidence }[];
  timeline: { value: string; reason: string; confidence: Confidence } | null;
  /** Whether this is a departure from a requirement (non-compliance) or a noted condition (observation). */
  findingType: { value: "non-compliance" | "observation" | "needs-evidence" | "compliant"; reason: string; confidence: Confidence } | null;
  checkLink: { id: string; reason: string; confidence: Confidence } | null;
  /** The second opinion: the finding held against the policies, ICAO and
   *  statute the register cites for its check. Separate from `findingType`
   *  on purpose, so a reviewer sees two readings and any disagreement. */
  standardsCheck: StandardsCheck | null;
  photoNotes: string;
}

export type StandardsVerdict = "non-compliance" | "observation" | "compliant" | "cannot-judge";

/** One provision the model was allowed to cite, numbered S1, S2… in its context. */
export interface StandardSource {
  id: string;
  kind: "check" | "acsa" | "icao" | "statute";
  label: string;
}

export interface StandardsCheck {
  verdict: StandardsVerdict;
  reason: string;
  /** What is missing, or must be confirmed before this is quoted. */
  gap: string;
  confidence: Confidence;
  /** Only sources that were actually supplied; the rest are dropped by the parser. */
  sources: StandardSource[];
  /** True whenever an ICAO source is cited: the app holds ICAO's document
   *  names, never its text, so the clause is for the reviewer to confirm. */
  icaoUnverified: boolean;
}

/* ------------------------------------------------------- shortlist */

const STOP = new Set(
  "the a an and or of to in on at is are was were be been it its this that with for from by as not no has have had there their near next into over under than then also very quite some many few".split(" ")
);
const tokens = (s: string) =>
  (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w));

/** The checks a finding might belong to, best first. Same discipline and asset
 *  system are searched first; the discipline alone is the fallback when the
 *  system has none. Ranked by shared meaningful words between the finding's
 *  text and the check's requirement, question and area. Capped so the prompt
 *  stays small. */
export function shortlistChecks(
  f: Pick<Finding, "title" | "description" | "discipline" | "system">,
  checks: Check[],
  max = 12
): Check[] {
  /* The WHOLE discipline is searched, with a small bonus for the same asset
     system. The system alone is not trusted: "Building Maintenance" holds
     three records checks, and the roof-drainage check a "water ponding on
     roof" finding belongs to sits under "Roofs & Waterproofing". */
  const inDiscipline = checks.filter((c) => c.discipline === f.discipline);
  const pool = inDiscipline.length ? inDiscipline : checks;
  const want = new Set(tokens(`${f.title} ${f.description} ${f.system}`));
  return pool
    .map((c) => {
      const have = tokens(`${c.requirement} ${c.question ?? ""} ${c.area} ${c.system} ${c.assetClass ?? ""}`);
      let score = 0;
      for (const w of new Set(have)) if (want.has(w)) score++;
      if (f.system && c.system === f.system) score += 1;
      return { c, score };
    })
    .sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id))
    .slice(0, max)
    .map((x) => x.c);
}

/* --------------------------------------------------------- context */

export interface TriageInput {
  airport: string;
  finding: Finding;
  /** The linked check, when there is one. */
  check?: Check;
  /** For an unlinked finding: where to look for a match. */
  allChecks?: Check[];
  /** What the check's own desk observation says, when this visit recorded one. */
  deskNote?: string;
  /** The register's per-check reference notes (ICAO citations, spec extracts). */
  reference?: CheckReference;
  /** Photograph captions and voice-note transcripts, already gathered. */
  photoCaptions: string[];
  transcripts: string[];
  /** Rewrites ids written with another airport's prefix to this airport's, so the model never sees a foreign one. */
  localise?: (t: string) => string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** How much of a note is just the audit check's own wording: the share of the
 *  note's meaningful words that also appear in the check's question,
 *  requirement or target, 0 to 1. A note at 0.7 or more is a repeat of the check
 *  rather than an observation of the asset, and a check that is only repeated
 *  was, in practice, ticked as met (Sarel, 4 Dec 2026). Pure, so it is tested
 *  and shown to the model as a figure rather than left to its feel. */
export function checkOverlap(text: string, check: Pick<Check, "question" | "requirement" | "target">): number {
  const want = new Set(tokens(text));
  if (want.size < 2) return 0;
  const have = new Set(tokens(`${check.question ?? ""} ${check.requirement} ${check.target ?? ""}`));
  let hit = 0;
  for (const w of want) if (have.has(w)) hit++;
  return hit / want.size;
}

/** The provisions a finding can be held against, numbered so the model cites
 *  "S2" rather than typing a clause, and so the parser can refuse any id that
 *  was not on the list. Everything here is text the register already carries:
 *  nothing is added, and ICAO appears by document name only (its text is
 *  licensed and not held). */
export function standardsFor(check: Check, reference?: CheckReference): { lines: string[]; sources: StandardSource[] } {
  const sources: StandardSource[] = [];
  const lines: string[] = [];
  const add = (kind: StandardSource["kind"], label: string, extra = "") => {
    const id = `S${sources.length + 1}`;
    sources.push({ id, kind, label });
    lines.push(`  [${id}] ${label}${extra}`);
  };
  add("check", `Audit check requirement: ${clip(check.requirement, 400)}`);
  if (check.target) add("check", `Audit check target / threshold: ${clip(check.target, 240)}`);
  if (check.complianceTest) add("check", `What makes this check compliant: ${clip(check.complianceTest, 300)}`);
  if (check.acsaRequirement) add("acsa", `ACSA requirement: ${clip(check.acsaRequirement, 400)}`);
  if (check.acsaThreshold) add("acsa", `ACSA threshold: ${clip(check.acsaThreshold, 240)}`);
  for (const d of check.acsaDocs ?? []) {
    if (d.doc) add("acsa", `ACSA document ${d.doc}${d.clause ? ` cl. ${d.clause}` : ""}${d.title ? ` (${d.title})` : ""}`);
  }
  for (const sp of reference?.specs ?? []) {
    add("acsa", `Specified limit: ${clip(sp.text, 260)}${sp.source ? ` (${sp.source})` : ""}`);
    if (sources.length >= 14) break;
  }
  for (const b of basisItems(check.basis)) {
    add(b.icao ? "icao" : "statute", clip(b.text, 240), b.icao ? " (named only; ICAO's own text is not held)" : "");
  }
  if (!basisItems(check.basis).some((b) => b.icao)) {
    for (const t of reference?.icao?.items ?? []) add("icao", clip(t, 200), " (named only; ICAO's own text is not held)");
  }
  const head = ["STANDARDS AND POLICY THIS CHECK IS JUDGED AGAINST (the only provisions you may cite, by id):"];
  if (check.basisConfidence && check.basisConfidence !== "high") {
    head.push(`  Citation firmness: ${check.basisConfidence}; clauses are cited at document level, not confirmed.`);
  }
  if (check.basisNote) head.push(`  Register note: ${clip(check.basisNote, 300)}`);
  if (check.acsaConflict) head.push(`  Contradiction already identified in ACSA's own wording: ${clip(check.acsaConflict, 300)}`);
  return { lines: [...head, ...lines], sources };
}

export function buildTriageContext(i: TriageInput): { context: string; shortlist: Check[]; sources: StandardSource[] } {
  const f = i.finding;
  const raw = [f.title, f.description].map((x) => (x ?? "").trim()).filter(Boolean);
  // title and description are often the same words; say them once.
  const text = raw.length === 2 && (raw[0] === raw[1] || raw[1].startsWith(raw[0])) ? [raw[1]] : raw;
  const cleaned = cleanSpeech(text.join(". "));
  const lines: string[] = [
    `Airport: ${i.airport}`,
    `Discipline: ${f.discipline || "not set"}`,
    `Asset system: ${f.system || "not set (a general finding)"}${f.area ? ` · Area: ${f.area}` : ""}`,
    `Recorded as: ${f.findingType === "observation" ? "an observation" : f.findingType === "needs-evidence" ? "requires evidence to verify" : f.findingType === "non-compliance" ? "a non-compliance" : "not typed yet (the app shows it as a non-compliance until it is)"}`,
    ...(isInterviewClaim(f.description || f.title || "")
      ? [`Interview note: the text opens as what an interviewee said${isUnverifiedClaim(f.description || f.title || "") ? "; it states no gap and nothing was sighted, so it is a claim still waiting for evidence" : "; it also states a gap, a note or something sighted"}`]
      : []),
    "",
  ];

  let shortlist: Check[] = [];
  let sources: StandardSource[] = [];
  if (i.check) {
    const c = i.check;
    lines.push(`LINKED AUDIT CHECK ${checkRefOf(c.id)}`);
    lines.push(`  Requirement: ${clip(c.requirement, 600)}`);
    if (c.question) lines.push(`  Audit question: ${clip(c.question, 500)}`);
    if (c.target) lines.push(`  Target / threshold: ${clip(c.target, 300)}`);
    if (c.evidenceExpected) lines.push(`  Evidence expected: ${clip(c.evidenceExpected, 300)}`);
    if (i.deskNote?.trim()) lines.push(`  Desk note recorded for this check: ${clip(i.deskNote.trim(), 500)}`);
    const overlap = checkOverlap(cleaned || text.join(" "), c);
    if (text.length) {
      lines.push(`  Wording overlap: ${Math.round(overlap * 100)}% of the recorded note's words are the check's own words${overlap >= 0.7 ? " (a repeat of the check, not an observation of the asset)" : ""}.`);
    }
    lines.push("");
    const st = standardsFor(c, i.reference);
    sources = st.sources;
    lines.push(...st.lines, "");
  } else if (i.allChecks?.length) {
    shortlist = shortlistChecks(f, i.allChecks);
    lines.push("STANDARDS AND POLICY: none supplied, because the finding is not linked to a check. Set standardsCheck to cannot-judge and say so.", "");
    lines.push("NOT LINKED TO AN AUDIT CHECK. Shortlist of checks it might belong to (choose one id, or null):");
    for (const c of shortlist) {
      lines.push(`  - id ${c.id} · ${c.system || "no system"} · ${clip(c.question || c.requirement, 220)}`);
    }
    lines.push("");
  } else {
    lines.push("STANDARDS AND POLICY: none supplied, because the finding is not linked to a check. Set standardsCheck to cannot-judge and say so.", "");
    lines.push("NOT LINKED TO AN AUDIT CHECK, and no shortlist is available. Leave checkLink null.", "");
  }

  lines.push("WHAT THE AUDITOR RECORDED (verbatim):");
  lines.push(text.length ? text.map((t) => `  ${t}`).join("\n") : "  (nothing)");
  if (cleaned && cleaned !== text.join(". ")) lines.push(`Same text with speech fillers and known typos removed automatically: ${cleaned}`);
  if (i.transcripts.length) {
    lines.push("Voice-note transcripts:");
    for (const t of i.transcripts) lines.push(`  "${clip(t, 500)}"`);
  }
  lines.push(i.photoCaptions.length ? `Photograph captions: ${i.photoCaptions.map((c) => `"${clip(c, 160)}"`).join("; ")}` : "Photograph captions: none.");
  lines.push(`Photographs attached: ${f.attachments.filter((a) => a.kind === "photo").length}`);
  lines.push("");
  lines.push("ALREADY SET (change only where the text clearly contradicts it):");
  lines.push(`  Root cause: ${(f.rootCauseCategories ?? []).join(", ") || "not set"}`);
  lines.push(`  Impact: ${(f.impactAreas ?? []).join(", ") || "not set"}`);
  lines.push(`  Timeline: ${f.timeline || "not set"}`);
  if (f.safetyTag) lines.push("  Tagged by the auditor: Immediate Safety Concern");
  if (f.critical) lines.push("  Tagged by the auditor: Immediate Critical Item");
  const ctx = lines.join("\n");
  return { context: i.localise ? i.localise(ctx) : ctx, shortlist, sources };
}

/* ---------------------------------------------------------- parser */

function json(raw: string): unknown {
  const body = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(body);
  } catch {
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(body.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
    return null;
  }
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const conf = (v: unknown): Confidence => (v === "high" || v === "medium" || v === "low" ? v : "low");

/** Validates the model's answer. Throws a sentence a person can read when the
 *  answer is unusable; drops (never applies) any individual suggestion that
 *  falls outside the app's vocabularies. */
/** A question about the record's own reference or its prefix is never for the auditor at the asset. */
export function asksAboutReference(q: string): boolean {
  return /\b(reference|ref\.?|id|identifier)\s+(begins|starts|number|nr|prefix)\b|\bprefix\b|\b[A-Z]{2,5}-[A-Z]{2,5}-\d{2,4}\b/i.test(q);
}

export function parseTriage(raw: string, shortlist: Check[], original: string, supplied: StandardSource[] = []): TriageSuggestion {
  const j = json(raw) as Record<string, unknown> | null;
  if (!j || typeof j !== "object" || !j.finding || typeof j.finding !== "object") {
    throw new Error("The assistant did not answer in the expected shape.");
  }
  const fd = j.finding as Record<string, unknown>;
  const text = str(fd.text) || original;
  const modelKind = fd.kind === "restates-check" || fd.kind === "confirmation" || fd.kind === "unverified-claim" || fd.kind === "too-sparse" ? fd.kind : "observed";
  /* An interviewee's claim with no gap stated and nothing sighted still needs
     evidence whatever the model said: decided from the text, not on its word. */
  const kind = isUnverifiedClaim(original) && modelKind !== "too-sparse" ? "unverified-claim" : modelKind;
  const ex = (fd.extracted ?? {}) as Record<string, unknown>;

  const rootCauses = (Array.isArray(j.rootCauses) ? j.rootCauses : [])
    .map((x) => x as Record<string, unknown>)
    .filter((x) => ROOT_CAUSES.includes(str(x.category)))
    .slice(0, 2)
    .map((x) => ({ category: str(x.category), reason: str(x.reason), confidence: conf(x.confidence) }));
  const impactAreas = (Array.isArray(j.impactAreas) ? j.impactAreas : [])
    .map((x) => x as Record<string, unknown>)
    .filter((x) => IMPACT_AREAS.includes(str(x.area)))
    .slice(0, 3)
    .map((x) => ({ area: str(x.area), reason: str(x.reason), confidence: conf(x.confidence) }));
  const tl = (j.timeline ?? null) as Record<string, unknown> | null;
  const timeline = tl && TIMELINES.includes(str(tl.value)) ? { value: str(tl.value), reason: str(tl.reason), confidence: conf(tl.confidence) } : null;
  const ft = (j.findingType ?? null) as Record<string, unknown> | null;
  /* A note that only repeats the audit check, or paraphrases it closely, records
     no departure: in practice the check was ticked as met, so the type is most
     likely Compliant. That is the ONLY place Compliant is accepted from the
     model: for an observed condition a model saying "compliant" is dropped,
     because applying it would take a real finding out of the report. */
  const findingType =
    kind === "unverified-claim"
      ? {
          value: "needs-evidence" as const,
          reason:
            ft && str(ft.value) === "needs-evidence" && str(ft.reason)
              ? str(ft.reason)
              : "The note records what an interviewee said is in place. Nothing has been sighted and no departure is stated, so it requires evidence to verify.",
          confidence: ft && str(ft.value) === "needs-evidence" && conf(ft.confidence) === "high" ? ("high" as Confidence) : ("medium" as Confidence),
        }
      : kind === "restates-check" || kind === "confirmation"
      ? {
          value: "compliant" as const,
          reason:
            ft && str(ft.value) === "compliant" && str(ft.reason)
              ? str(ft.reason)
              : kind === "confirmation"
                ? "The note records a discussion or confirmation that the right thing is in place, with no departure from the requirement."
                : "The note repeats the audit check without recording a departure from it, so the check was most likely met.",
          confidence: ft && str(ft.value) === "compliant" ? (conf(ft.confidence) === "low" ? "medium" : conf(ft.confidence)) : ("medium" as Confidence),
        }
      : ft && str(ft.value) === "needs-evidence" && recordsSightingOrGap(original)
        ? null
        : ft && (str(ft.value) === "non-compliance" || str(ft.value) === "observation" || str(ft.value) === "needs-evidence")
        ? { value: str(ft.value) as "non-compliance" | "observation" | "needs-evidence", reason: str(ft.reason), confidence: conf(ft.confidence) }
        : null;
  const cl = (j.checkLink ?? null) as Record<string, unknown> | null;
  const linkId = cl ? str(cl.id) : "";
  const checkLink = linkId && shortlist.some((c) => c.id === linkId) ? { id: linkId, reason: str(cl?.reason), confidence: conf(cl?.confidence) } : null;

  const standardsCheck = kind === "restates-check" || kind === "confirmation" || kind === "unverified-claim" ? null : parseStandards(j.standardsCheck, supplied);

  return {
    finding: {
      text,
      // "changed" is decided here, from the text, not taken on the model's word.
      changed: text.replace(/\s+/g, " ").trim() !== original.replace(/\s+/g, " ").trim(),
      kind,
      basis: str(fd.basis),
      extracted: { cause: str(ex.cause), recommendation: str(ex.recommendation) },
      needsAuditor: (Array.isArray(fd.needsAuditor) ? fd.needsAuditor : []).map(str).filter((q) => q && !asksAboutReference(q)).slice(0, 4),
    },
    rootCauses,
    rootCauseQuestion: str(j.rootCauseQuestion),
    impactAreas,
    timeline,
    findingType,
    checkLink,
    standardsCheck,
    photoNotes: str(j.photoNotes),
  };
}

/** The standards check, validated. A verdict needs a provision behind it: ids
 *  the model invented are dropped, and a verdict left with none becomes
 *  "cannot-judge". Any ICAO source marks the result as unverified, because the
 *  app never holds ICAO's text. */
export function parseStandards(raw: unknown, supplied: StandardSource[]): StandardsCheck | null {
  const sc = (raw ?? null) as Record<string, unknown> | null;
  if (!sc || typeof sc !== "object") return null;
  const v = str(sc.verdict);
  const wanted = v === "non-compliance" || v === "observation" || v === "compliant" || v === "cannot-judge" ? (v as StandardsVerdict) : null;
  if (!wanted) return null;
  const ids = new Set((Array.isArray(sc.sources) ? sc.sources : []).map(str));
  const sources = supplied.filter((x) => ids.has(x.id));
  const grounded = wanted === "cannot-judge" || sources.length > 0;
  const verdict: StandardsVerdict = grounded ? wanted : "cannot-judge";
  return {
    verdict,
    reason: grounded ? str(sc.reason) : "No provision from the register supports a verdict on this finding.",
    gap: str(sc.gap),
    confidence: grounded ? conf(sc.confidence) : "low",
    sources: verdict === "cannot-judge" ? [] : sources,
    icaoUnverified: verdict !== "cannot-judge" && sources.some((x) => x.kind === "icao"),
  };
}

/** How the second opinion sits against what the finding is recorded as. */
export function standardsAgreement(
  s: Pick<TriageSuggestion, "findingType" | "standardsCheck">,
  f: Pick<Finding, "findingType">
): "none" | "agrees" | "differs" {
  const sc = s.standardsCheck;
  if (!sc || sc.verdict === "cannot-judge") return "none";
  const other = s.findingType?.value ?? (f.findingType === "observation" ? "observation" : f.findingType === "compliant" ? "compliant" : f.findingType === "needs-evidence" ? "needs-evidence" : "non-compliance");
  return other === sc.verdict ? "agrees" : "differs";
}

/** What Accept applies without a second look: the wording, and every other
 *  suggestion at medium or high confidence. Low-confidence suggestions are
 *  shown and left for the reviewer to accept one by one. */
const words = (t: string) =>
  t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2);

/** Whether the finding's heading is just its own raw note (or a clipped part of
 *  it), and so should become the cleaned wording. The table and the report show
 *  `title` first, so a cleaned description under an old heading looks as if
 *  nothing happened. (No longer decides what Accept writes: cleaned wording
 *  now always goes in the heading too, so one field explains the issue.) */
export function titleFollowsWording(f: Pick<Finding, "title" | "description">): boolean {
  const t = (f.title ?? "").trim();
  if (!t) return true;
  const d = (f.description ?? "").trim();
  if (!d || t === d) return true;
  const tw = words(t);
  if (!tw.length) return true;
  const dw = new Set(words(d));
  return tw.filter((w) => dw.has(w)).length / tw.length >= 0.6;
}

/** The patch that puts `text` on a finding as its new wording — the description,
 *  and the heading too when the heading was only its own raw note. */
export function wordingPatch(f: Pick<Finding, "title" | "description">, text: string): Partial<Finding> {
  void f;
  return { description: text, title: text };
}

export function patchFor(s: TriageSuggestion, f: Finding, opts: { onlyConfident: boolean }): Partial<Finding> {
  const ok = (c: Confidence) => !opts.onlyConfident || c !== "low";
  const patch: Partial<Finding> = {};
  if (s.finding.changed && s.finding.kind !== "restates-check" && s.finding.kind !== "confirmation" && s.finding.kind !== "unverified-claim") {
    patch.description = s.finding.text;
    patch.title = s.finding.text;
  }
  const rc = s.rootCauses.filter((x) => ok(x.confidence)).map((x) => x.category);
  if (rc.length) patch.rootCauseCategories = Array.from(new Set([...(f.rootCauseCategories ?? []), ...rc]));
  const im = s.impactAreas.filter((x) => ok(x.confidence)).map((x) => x.area);
  if (im.length) patch.impactAreas = Array.from(new Set([...(f.impactAreas ?? []), ...im]));
  if (s.timeline && ok(s.timeline.confidence) && !f.timeline) patch.timeline = s.timeline.value;
  /* A type the auditor chose themselves is never overwritten by Accept all; the per-field Apply can. */
  /* An interviewee's claim still waiting for evidence also replaces "non-compliance": that is
     what the app calls any note nobody has typed (Sarel, 5 Dec 2026). Never an observation or compliant the auditor chose. */
  const claimOverNc = s.finding.kind === "unverified-claim" && f.findingType === "non-compliance";
  if (s.findingType && ok(s.findingType.confidence) && (f.findingType === undefined || claimOverNc) && s.findingType.value !== "non-compliance") patch.findingType = s.findingType.value;
  if (s.checkLink && ok(s.checkLink.confidence) && !f.checkId) patch.checkId = s.checkLink.id;
  return patch;
}
