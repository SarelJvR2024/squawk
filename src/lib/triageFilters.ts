import { useSyncExternalStore } from "react";
import type { Finding } from "./types";
import { priorityFor } from "./reviewRisk";

/** THE TRIAGE TOOLBAR FILTERS, held where both the table and the chip row can
 *  read them (Sarel, 4 Dec 2026: "these top filters and counts don't add up and
 *  don't update when filters are applied in other areas, i.e. per discipline").
 *
 *  Search, Discipline, Asset system, Priority and Timeline used to live inside
 *  the table, so the chips above it counted the whole airport whatever was
 *  chosen. They live here now, and `matchesToolbar` is the ONE test both the
 *  table's rows and the chips' counts use, so a count can never disagree with
 *  the list it describes. */
export interface ToolbarFilters {
  q: string;
  discipline: string;
  system: string;
  priority: string;
  timeline: string;
}

export const EMPTY_TOOLBAR: ToolbarFilters = { q: "", discipline: "", system: "", priority: "", timeline: "" };

export function matchesToolbar(f: Finding, fx: ToolbarFilters): boolean {
  if (fx.discipline && f.discipline !== fx.discipline) return false;
  if (fx.system && f.system !== fx.system) return false;
  if (fx.timeline && f.timeline !== fx.timeline) return false;
  if (fx.priority) {
    const p = priorityFor(f)?.priority ?? "none";
    if (p !== fx.priority) return false;
  }
  const q = fx.q.trim().toLowerCase();
  if (q) {
    /* the audit check code too (search "ELE-006"): rows whose text is the check's question never contained it */
    const hay = `${f.checkId ?? ""} ${f.title} ${f.description} ${f.discipline} ${f.system} ${f.actionPlan ?? ""}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

let current: ToolbarFilters = EMPTY_TOOLBAR;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => current;
const serverSnapshot = () => EMPTY_TOOLBAR;

export function setToolbarFilters(next: ToolbarFilters): void {
  current = next;
  for (const l of listeners) l();
}
/** The filters start empty every time the table opens, as they always did. */
export function resetToolbarFilters(): void {
  if (current !== EMPTY_TOOLBAR) setToolbarFilters(EMPTY_TOOLBAR);
}
export function useToolbarFilters(): ToolbarFilters {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
