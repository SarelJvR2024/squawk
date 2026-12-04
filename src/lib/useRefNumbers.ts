"use client";

/** Hands out report reference numbers (src/lib/refNumbers.ts) to every
 *  reportable finding and evidence item that has none. Mounted once, in the
 *  shell, so numbers exist before anyone opens the report. Does nothing when
 *  nothing needs a number, which is what keeps it from looping. */

import { useEffect } from "react";
import { disciplineFor } from "./evidence";
import { planIsEmpty, planRefNumbers } from "./refNumbers";
import { checksAt } from "./register";
import { useStore } from "./store";
import type { EvidenceItem } from "./types";

const maps = new Map<string, Map<string, string>>();
function disciplineOfCheck(entity: string): (id: string) => string | undefined {
  let m = maps.get(entity);
  if (!m) {
    m = new Map();
    for (const c of checksAt(entity)) m.set(c.id, c.discipline);
    maps.set(entity, m);
  }
  const mm = m;
  return (id) => mm.get(id);
}

export function evidenceDisciplineOf(e: EvidenceItem): string {
  return disciplineFor(e, disciplineOfCheck(e.entity));
}

export function useRefNumbers(): void {
  const findings = useStore((s) => s.findings);
  const evidenceItems = useStore((s) => s.evidenceItems);
  const apply = useStore((s) => s.applyRefNumbers);
  useEffect(() => {
    const plan = planRefNumbers(findings, evidenceItems, evidenceDisciplineOf);
    if (!planIsEmpty(plan)) apply(plan);
  }, [findings, evidenceItems, apply]);
}
