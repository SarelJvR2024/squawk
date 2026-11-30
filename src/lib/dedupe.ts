/** FIND AND MERGE DUPLICATE FINDINGS — Sarel, 28 Nov 2026: "add another AI tool
 *  [on the Triage page] to identify and merge duplicates... per discipline... so
 *  the comments can be merged... and give me a recommendation. What do we do
 *  with photos?"
 *
 *  Three jobs, all pure so they test without a browser:
 *    · buildDedupeContext — what the model is told about one discipline.
 *    · parseDedupe        — what it said, validated against the real findings.
 *    · localClusters      — the same question answered with no model, so the
 *                           tool still works offline (wording is then a plain
 *                           join, and the reviewer edits it).
 *  and mergePatch, which decides what the kept finding becomes.
 *
 *  Nothing here writes. The merge itself is store.mergeFindings, which is soft
 *  and undoable (Finding.mergedFrom). */

import { TIMELINES } from "./riskVocab";
import { checkRefOf } from "./reportText";
import { docRefLabel } from "./library";
import type { AcsaDocRef, Check, Finding } from "./types";

export type Confidence = "high" | "medium" | "low";

export interface DedupeCluster {
  members: string[];
  keep: string;
  /** "duplicate": one defect recorded twice, safe to merge. "same-pattern": the
   *  same KIND of defect in different places — merging would lose locations,
   *  so it is offered but never pre-selected. */
  kind: "duplicate" | "same-pattern";
  confidence: Confidence;
  reason: string;
  mergedText: string;
  photoAdvice: string;
  source: "ai" | "local";
}

export const bodyOf = (f: Finding): string => (f.description || f.title || "").replace(/\s+/g, " ").trim();
const photosOf = (f: Finding) => (f.attachments ?? []).filter((a) => a.kind === "photo");
const voiceOf = (f: Finding) => (f.attachments ?? []).filter((a) => a.kind === "voice");
const typeOf = (f: Finding) => f.findingType ?? "non-compliance";

/** Photograph and voice-note counts across a set of findings, and how many of
 *  the photographs are the very same file (same stored image) — those are the
 *  only ones that can be dropped without anyone looking. */
export function photoSummary(fs: Finding[]): { photos: number; voice: number; sameFile: number } {
  let photos = 0, voice = 0;
  const seen = new Set<string>();
  let sameFile = 0;
  for (const f of fs) {
    photos += photosOf(f).length;
    voice += voiceOf(f).length;
    for (const a of f.attachments ?? []) {
      if (!a.blobKey) continue;
      if (seen.has(a.blobKey)) sameFile++;
      else seen.add(a.blobKey);
    }
  }
  return { photos, voice, sameFile };
}

export function buildDedupeContext(opts: {
  airport: string;
  discipline: string;
  findings: Finding[];
  checksById: Map<string, Check>;
}): string {
  const lines: string[] = [`Airport: ${opts.airport}`, `Discipline: ${opts.discipline}`, `Findings: ${opts.findings.length}`, ""];
  for (const f of opts.findings) {
    const chk = f.checkId ? opts.checksById.get(f.checkId) : undefined;
    lines.push(
      `[${f.id}] system: ${f.system || "not set"} | audit check: ${chk ? checkRefOf(chk.id) : "not linked"} | recorded as: ${typeOf(f) === "observation" ? "an observation" : "a non-compliance"} | photographs: ${photosOf(f).length} | voice notes: ${voiceOf(f).length}`
    );
    lines.push(`  Text: ${bodyOf(f).slice(0, 700) || "(none)"}`);
    for (const v of voiceOf(f)) if (v.transcript?.trim()) lines.push(`  Voice transcript: ${v.transcript.trim().slice(0, 300)}`);
    photosOf(f).slice(0, 6).forEach((a, i) => {
      const bits = [a.caption?.trim(), a.location?.trim() ? `at ${a.location.trim()}` : ""].filter(Boolean).join(" — ");
      lines.push(`  Photograph ${i + 1}: ${bits || "no caption"}`);
    });
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ pick */

/** The finding to keep: the most specific text, then a check link, then the
 *  most photographs. */
export function pickKeep(fs: Finding[]): Finding {
  const digits = (s: string) => (s.match(/\d+/g) ?? []).length;
  return [...fs].sort(
    (a, b) =>
      digits(bodyOf(b)) - digits(bodyOf(a)) ||
      Number(!!b.checkId) - Number(!!a.checkId) ||
      photosOf(b).length - photosOf(a).length ||
      bodyOf(b).length - bodyOf(a).length
  )[0];
}

/* ----------------------------------------------------------------- parse */

const CONF = new Set(["high", "medium", "low"]);

export function parseDedupe(raw: string, findings: Finding[]): DedupeCluster[] {
  let j: unknown;
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    j = JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return [];
    try { j = JSON.parse(m[0]); } catch { return []; }
  }
  const list = (j as { clusters?: unknown })?.clusters;
  if (!Array.isArray(list)) return [];
  const byId = new Map(findings.map((f) => [f.id, f]));
  const used = new Set<string>();
  const out: DedupeCluster[] = [];
  for (const c of list as Record<string, unknown>[]) {
    const ids = [...new Set(Array.isArray(c.members) ? (c.members as unknown[]).map(String) : [])].filter((id) => byId.has(id) && !used.has(id));
    if (ids.length < 2) continue;
    ids.forEach((id) => used.add(id));
    const keep = ids.includes(String(c.keep)) ? String(c.keep) : pickKeep(ids.map((id) => byId.get(id)!)).id;
    const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
    out.push({
      members: ids,
      keep,
      kind: c.kind === "duplicate" ? "duplicate" : "same-pattern",
      confidence: CONF.has(String(c.confidence)) ? (c.confidence as Confidence) : "low",
      reason: str(c.reason),
      mergedText: str(c.mergedText) || bodyOf(byId.get(keep)!),
      photoAdvice: str(c.photoAdvice),
      source: "ai",
    });
  }
  return out;
}

/* ----------------------------------------------------------------- local */

const STOP = new Set("the a an of at on in to and or is was were are be been for with by near from that this it as into has have had not no".split(" "));
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");
const tokens = (s: string) =>
  new Set(
    s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem)
  );
export function similarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((t) => B.has(t) && n++);
  return n / (A.size + B.size - n);
}

/** Candidate duplicates with no model: same system, and the wording overlaps.
 *  Deliberately conservative — it will miss a re-worded duplicate, which the
 *  AI pass exists to catch, rather than propose false merges. */
export function localClusters(findings: Finding[]): DedupeCluster[] {
  const parent = new Map(findings.map((f) => [f.id, f.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const score = new Map<string, number>();
  for (let i = 0; i < findings.length; i++) {
    for (let j = i + 1; j < findings.length; j++) {
      const a = findings[i], b = findings[j];
      if ((a.system || "") !== (b.system || "")) continue;
      const s = similarity(bodyOf(a), bodyOf(b));
      const sameCheck = !!a.checkId && a.checkId === b.checkId;
      if (s >= 0.55 || (sameCheck && s >= 0.4)) {
        parent.set(find(a.id), find(b.id));
        score.set(a.id, Math.max(score.get(a.id) ?? 0, s));
        score.set(b.id, Math.max(score.get(b.id) ?? 0, s));
      }
    }
  }
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const r = find(f.id);
    groups.set(r, [...(groups.get(r) ?? []), f]);
  }
  const out: DedupeCluster[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const keep = pickKeep(g);
    const have = bodyOf(keep);
    const extra = g
      .filter((f) => f.id !== keep.id)
      .flatMap((f) => bodyOf(f).split(/(?<=[.!?])\s+/))
      .filter((sent) => sent.trim() && similarity(have, sent) < 0.6);
    const best = Math.min(...g.map((f) => score.get(f.id) ?? 0));
    out.push({
      members: g.map((f) => f.id),
      keep: keep.id,
      kind: "duplicate",
      confidence: best >= 0.75 ? "high" : "medium",
      reason: "Same asset system and closely matching wording.",
      mergedText: [have, ...extra].join(" ").replace(/\s+/g, " ").trim(),
      photoAdvice: "",
      source: "local",
    });
  }
  return out;
}

/* ------------------------------------------------------------ merge patch */

const uniq = (xs: string[]) => [...new Set(xs)];

/** What the kept finding becomes: the chosen wording, the union of root causes
 *  and impact areas, the most urgent timeline, critical/safety if ANY member is,
 *  non-compliance if any member is, and the first audit-check link going. Only
 *  fields that actually change are returned.
 *
 *  CITED DOCS / ROOT-CAUSE NOTE / ROOT-CAUSE CONFIRMED / ACTION PLAN — found
 *  missing by the standing sync-integrity review: a merged-away finding is
 *  soft-deleted (store.mergeFindings reuses Finding.deletedAt), so it drops
 *  out of the live findings list findingRiskFieldsFor() (sharepoint.ts)
 *  aggregates onto the hazard's portal row and the workbook export — any of
 *  these four a member carried and the kept finding didn't would otherwise
 *  silently vanish from both the moment the merge lands, never flagged
 *  anywhere. Same union/join shapes findingRiskFieldsFor already uses for the
 *  hazard-level aggregation of these exact fields, not a second convention:
 *  citedDocs deduped on the same docRefLabel() the UI renders, the two notes
 *  joined distinct-non-empty with " | ", confirmed true if ANY member said so. */
export function mergePatch(keep: Finding, members: Finding[], mergedText: string): Partial<Finding> {
  const all = [keep, ...members.filter((m) => m.id !== keep.id)];
  const patch: Partial<Finding> = {};
  const text = mergedText.replace(/\s+/g, " ").trim();
  if (text && text !== bodyOf(keep)) patch.description = text;
  if (!keep.title?.trim()) {
    const t = all.map((f) => f.title?.trim()).find(Boolean);
    if (t) patch.title = t;
  }
  const rc = uniq(all.flatMap((f) => f.rootCauseCategories ?? []));
  if (rc.length && rc.join("|") !== (keep.rootCauseCategories ?? []).join("|")) patch.rootCauseCategories = rc;
  const im = uniq(all.flatMap((f) => f.impactAreas ?? []));
  if (im.length && im.join("|") !== (keep.impactAreas ?? []).join("|")) patch.impactAreas = im;
  const tl = all
    .map((f) => f.timeline)
    .filter((t): t is string => !!t && TIMELINES.includes(t))
    .sort((a, b) => TIMELINES.indexOf(a) - TIMELINES.indexOf(b))[0];
  if (tl && tl !== keep.timeline) patch.timeline = tl;
  if (!keep.critical && all.some((f) => f.critical)) patch.critical = true;
  if (!keep.safetyTag && all.some((f) => f.safetyTag)) patch.safetyTag = true;
  if (typeOf(keep) !== "non-compliance" && all.some((f) => typeOf(f) === "non-compliance")) patch.findingType = "non-compliance";
  if (!keep.checkId) {
    const c = all.find((f) => f.checkId)?.checkId;
    if (c) patch.checkId = c;
  }
  const docs = new Map<string, AcsaDocRef>();
  for (const f of all) for (const d of f.citedDocs ?? []) docs.set(docRefLabel(d), d);
  if (docs.size && docs.size !== (keep.citedDocs ?? []).length) {
    patch.citedDocs = [...docs.values()];
  }
  const notes = uniq(all.map((f) => f.rootCauseNote?.trim()).filter((n): n is string => !!n));
  const joinedNotes = notes.join(" | ");
  if (notes.length && joinedNotes !== (keep.rootCauseNote ?? "")) patch.rootCauseNote = joinedNotes;
  if (!keep.rootCauseConfirmed && all.some((f) => f.rootCauseConfirmed)) patch.rootCauseConfirmed = true;
  const plans = uniq(all.map((f) => f.actionPlan?.trim()).filter((p): p is string => !!p));
  const joinedPlans = plans.join(" | ");
  if (plans.length && joinedPlans !== (keep.actionPlan ?? "")) patch.actionPlan = joinedPlans;
  return patch;
}
