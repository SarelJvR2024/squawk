/** REPORT REFERENCE NUMBERS — `ORT-CIV-F-012`.
 *
 *  Sarel, 4 Dec 2026: "for all items in the report, evidence, findings,
 *  observations etc add a ref number." Chosen format: audit code, discipline
 *  code, a kind letter, and a running number per audit and discipline.
 *
 *    ORT-CIV-F-012   a non-compliance
 *    ORT-CIV-O-012   the SAME record, once it is an observation
 *    ORT-CIV-E-004   an evidence request
 *
 *  THE NUMBER IS THE IDENTITY, THE LETTER IS A LABEL. A finding and an
 *  observation are one record that the auditor can flip in triage, so they
 *  share one number series per audit and discipline and the letter follows the
 *  current type. If each letter counted from 001 on its own, flipping one
 *  would renumber it, and a ref already quoted to ACSA would point at nothing.
 *  Searching "CIV-012" always finds the item. Evidence has its own series.
 *
 *  Numbers are STORED on the record (`refNo`) the first time the item is
 *  reportable, and continue from the highest ever held, so a number is never
 *  reused after a deletion or a merge — same rule as photo refs (photos.ts).
 *
 *  Which items take a number: the ones a report can print. Soft-deleted and
 *  merged-away rows, internal notes and Compliant rows do not, so the hundreds
 *  of "pull-in" notes an audit creates never burn numbers.
 *
 *  Two devices can hand the same number to different items before they sync.
 *  `planRefNumbers` is deterministic and resolves it the same way everywhere:
 *  the earlier-created item keeps the number, the later one is re-issued the
 *  next free one. Pure; no store, no React. */

import { CHECKS } from "./register";
import type { EvidenceItem, Finding } from "./types";

/** Entity code → the audit code the filing scheme uses (project doc
 *  "Numbering and filing scheme", section 2). Not the programme's `short`
 *  names, which differ (ORTIA, CTIA). */
export const AUDIT_REF_CODE: Record<string, string> = {
  FAOR: "ORT",
  HO: "COR",
  FAEL: "KPA",
  FAPE: "CDSIA",
  FALE: "KSIA",
  FAGG: "GRJ",
  FAKM: "KIM",
  FABL: "BFN",
  FAUP: "UTN",
  FACT: "CPT",
};
export const auditRefCode = (entity: string) => AUDIT_REF_CODE[entity] ?? entity;

let discCodes: Map<string, string> | null = null;
/** "Civil" → "CIV", read off the register's own check ids (KSIA-CIV-028), so a
 *  discipline added to the register gets its code with no edit here. */
export function disciplineRefCode(discipline: string | null | undefined): string {
  if (!discCodes) {
    discCodes = new Map();
    for (const c of CHECKS) {
      const m = /^[A-Z]{2,5}-([A-Z]{2,5})-\d/.exec(c.id);
      if (m && !discCodes.has(c.discipline)) discCodes.set(c.discipline, m[1]);
    }
  }
  const d = (discipline ?? "").trim();
  if (!d) return "GEN";
  return discCodes.get(d) ?? (d.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "GEN");
}

const pad = (n: number) => String(n).padStart(3, "0");

/** Whether a finding takes a number. */
export function takesFindingNo(f: Finding): boolean {
  return !f.deletedAt && !f.mergedInto && !f.internalOnly && f.findingType !== "compliant";
}

/** `ORT-CIV-F-012`, or "" while the item has no number yet. */
export function findingRef(f: Pick<Finding, "entity" | "discipline" | "findingType" | "refNo">): string {
  if (!f.refNo) return "";
  const letter = (f.findingType ?? "non-compliance") === "non-compliance" ? "F" : "O";
  return `${auditRefCode(f.entity)}-${disciplineRefCode(f.discipline)}-${letter}-${pad(f.refNo)}`;
}

/** `ORT-CIV-E-004`. `discipline` is the evidence item's resolved discipline
 *  (disciplineFor), which the caller owns. */
export function evidenceRef(e: Pick<EvidenceItem, "entity" | "refNo">, discipline: string): string {
  if (!e.refNo) return "";
  return `${auditRefCode(e.entity)}-${disciplineRefCode(discipline)}-E-${pad(e.refNo)}`;
}

export interface RefPlan {
  /** id → number to store, only where something must change. */
  findings: Record<string, number>;
  evidence: Record<string, number>;
}

interface Row {
  id: string;
  scope: string;
  order: number;
  no: number | undefined;
  eligible: boolean;
}

/** One series. Items already holding a number keep it unless another earlier
 *  item in the same scope holds the same one; eligible items without a number
 *  take the next free ones in creation order. */
function plan(rows: Row[]): Record<string, number> {
  const out: Record<string, number> = {};
  const byScope = new Map<string, Row[]>();
  for (const r of rows) {
    let l = byScope.get(r.scope);
    if (!l) byScope.set(r.scope, (l = []));
    l.push(r);
  }
  const cmp = (a: Row, b: Row) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const list of byScope.values()) {
    list.sort(cmp);
    const held = new Set<number>();
    let highest = 0;
    for (const r of list) if (r.no) highest = Math.max(highest, r.no);
    const needs: Row[] = [];
    for (const r of list) {
      if (r.no && !held.has(r.no)) held.add(r.no);
      else if (r.eligible) needs.push(r); // no number, or a clash with an earlier item
    }
    for (const r of needs) out[r.id] = ++highest;
  }
  return out;
}

/** What to write so every reportable item has a unique number. Empty when
 *  nothing needs doing, which is what stops the effect that applies it. */
export function planRefNumbers(
  findings: Finding[],
  evidence: EvidenceItem[],
  evidenceDiscipline: (e: EvidenceItem) => string
): RefPlan {
  return {
    findings: plan(
      findings.map((f) => ({
        id: f.id,
        scope: `${f.entity}|${disciplineRefCode(f.discipline)}`,
        order: f.createdAt ?? 0,
        no: f.refNo,
        eligible: takesFindingNo(f),
      }))
    ),
    evidence: plan(
      evidence.map((e) => ({
        id: e.id,
        scope: `${e.entity}|${disciplineRefCode(evidenceDiscipline(e))}`,
        order: e.createdAt ?? 0,
        no: e.refNo,
        eligible: true,
      }))
    ),
  };
}

export const planIsEmpty = (p: RefPlan) => Object.keys(p.findings).length === 0 && Object.keys(p.evidence).length === 0;
