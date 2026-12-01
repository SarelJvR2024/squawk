"use client";

import { useEffect, useMemo, useState } from "react";
import { Btn } from "@/components/ui/primitives";
import { DisciplineSelect } from "@/components/ui/DisciplineSelect";
import { ALL_DISCIPLINES, useStore } from "@/lib/store";
import { CHECKS } from "@/lib/register";
import {
  alreadyRequested,
  groupsFor,
  learnedEvidence,
  learnedFor,
  planStandardRequests,
  type StandardEvidenceItem,
} from "@/lib/standardEvidence";
import { siteFor } from "@/lib/sites";

/** STANDARD EVIDENCE PICKER. A menu of what an audit usually asks ACSA for,
 *  per discipline (src/lib/standardEvidence.ts). The auditor ticks what
 *  applies at THIS airport and confirms; only then are requests written, one
 *  evidence item each, through the same `addEvidenceItem` the + sheet and the
 *  Setup bulk import use. Anything already requested here shows as such and
 *  cannot be ticked, so re-opening the picker never duplicates.
 *
 *  It is a plain block, so the Evidence page shows it inline and the
 *  "Standard list" sheet wraps the very same component. */
const HIDE_KEY = "squawk-hidden-learned-evidence";
function loadHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDE_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export default function StandardEvidencePicker({
  entityCode,
  initialDiscipline,
  onAdded,
  resetKey,
}: {
  entityCode: string;
  /** Discipline to start on, e.g. the page's current discipline filter. */
  initialDiscipline?: string;
  /** Called after requests are written, with how many. */
  onAdded?: (n: number) => void;
  /** Changing this clears the ticks and the "added" message (sheet re-open). */
  resetKey?: unknown;
}) {
  const allItems = useStore((s) => s.evidenceItems);
  const visit = useStore((s) => s.visit);
  const add = useStore((s) => s.addEvidenceItem);
  const [discipline, setDiscipline] = useState<string>(
    initialDiscipline && ALL_DISCIPLINES.includes(initialDiscipline) ? initialDiscipline : ALL_DISCIPLINES[0] ?? "Electrical",
  );
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<number | null>(null);
  /* Learned options the auditor has hidden (a typo, a one-off). Device-local, like the learned
     list itself; hiding never deletes a request that was actually made. */
  const [hidden, setHidden] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  useEffect(() => setHidden(loadHidden()), []);
  const setHiddenSaved = (next: string[]) => {
    setHidden(next);
    try {
      localStorage.setItem(HIDE_KEY, JSON.stringify(next));
    } catch {
      /* private window: hidden for this visit only */
    }
  };

  useEffect(() => {
    setTicked(new Set());
    setAdded(null);
  }, [resetKey]);

  /* Follow the page's discipline filter when it changes to a real discipline. */
  useEffect(() => {
    if (initialDiscipline && ALL_DISCIPLINES.includes(initialDiscipline)) {
      setDiscipline(initialDiscipline);
      setTicked(new Set());
    }
  }, [initialDiscipline]);

  /* "Already requested" is per airport AND per audit: the same request is
     legitimately made again at the next audit of the same airport. */
  const titles = useMemo(
    () => allItems.filter((e) => e.entity === entityCode && e.originVisit === visit).map((e) => e.title),
    [allItems, entityCode, visit],
  );
  const disciplineOfCheck = useMemo(() => {
    const m = new Map(CHECKS.map((c) => [c.id, c.discipline]));
    return (id: string) => m.get(id);
  }, []);
  const learned = useMemo(() => learnedEvidence(allItems, disciplineOfCheck), [allItems, disciplineOfCheck]);
  const learnedAll = useMemo(() => learnedFor(learned, discipline), [learned, discipline]);
  const hiddenHere = learnedAll.filter((l) => hidden.includes(l.id));
  const learnedHere = showHidden ? learnedAll : learnedAll.filter((l) => !hidden.includes(l.id));
  const groups = useMemo(() => groupsFor(discipline), [discipline]);
  const all = useMemo(() => [...groups.flatMap((g) => g.items), ...learnedHere], [groups, learnedHere]);
  const open_ = all.filter((it) => !alreadyRequested(it, titles));
  const chosen = all.filter((it) => ticked.has(it.id) && !alreadyRequested(it, titles));
  const site = siteFor(entityCode);
  const place = site?.name ?? entityCode;

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = () => {
    const plan = planStandardRequests(chosen, discipline, titles);
    for (const p of plan) add(p.title, p.seed);
    setAdded(plan.length);
    setTicked(new Set());
    onAdded?.(plan.length);
  };

  const row = (it: StandardEvidenceItem) => {
    const done = alreadyRequested(it, titles);
    const isLearned = it.id.startsWith("learned:");
    const isHidden = hidden.includes(it.id);
    const on = done || ticked.has(it.id);
    return (
      <li key={it.id}>
        <label
          className="flex cursor-pointer items-start gap-3 rounded-[11px] border px-3 py-[9px] transition-[var(--t)]"
          style={{
            borderColor: on && !done ? "var(--acc)" : "var(--line)",
            background: on && !done ? "var(--acc-soft, var(--panel))" : "var(--panel)",
            opacity: done ? 0.6 : 1,
          }}
        >
          <input
            type="checkbox"
            className="mt-[2px] h-[18px] w-[18px] shrink-0"
            checked={on}
            disabled={done}
            onChange={() => toggle(it.id)}
            data-testid={`std-evidence-${it.id}`}
          />
          <span className="min-w-0">
            <span className="block text-[13px] font-medium">{it.title}</span>
            <span className="block text-[11px]" style={{ color: "var(--ink-3)" }}>
              {done ? "Already requested here · " : ""}
              {it.basis}
            </span>
          </span>
          {isLearned && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setHiddenSaved(isHidden ? hidden.filter((h) => h !== it.id) : [...hidden, it.id]);
                setTicked((t) => {
                  const n = new Set(t);
                  n.delete(it.id);
                  return n;
                });
              }}
              className="ml-auto shrink-0 rounded-[7px] border px-2 py-1 text-[11px]"
              style={{ borderColor: "var(--line-2)", color: "var(--ink-3)" }}
              data-testid={`std-evidence-hide-${it.id}`}
              aria-label={`${isHidden ? "Show again" : "Hide from the list"}: ${it.title}`}
            >
              {isHidden ? "Show again" : "Hide"}
            </button>
          )}
        </label>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <DisciplineSelect
          value={discipline}
          onChange={(v: string) => {
            setDiscipline(v);
            setTicked(new Set());
          }}
          options={ALL_DISCIPLINES.map((d) => ({ value: d, label: d }))}
          ariaLabel="Discipline"
          className="min-w-[200px]"
        />
        <button
          type="button"
          className="text-[12px] underline"
          style={{ color: "var(--ink-2)" }}
          onClick={() => setTicked(new Set(open_.map((it) => it.id)))}
          data-testid="std-evidence-select-all"
        >
          Select all not yet requested ({open_.length})
        </button>
        {ticked.size > 0 && (
          <button type="button" className="text-[12px] underline" style={{ color: "var(--ink-3)" }} onClick={() => setTicked(new Set())}>
            Clear
          </button>
        )}
      </div>
      {groups.map((g) => (
        <section key={g.discipline} className="mb-4" aria-label={g.discipline}>
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide" style={{ color: "var(--ink-3)" }}>
            {g.discipline === "All disciplines" ? "Every discipline" : g.discipline}
          </h3>
          <ul className="flex flex-col gap-1">{g.items.map(row)}</ul>
        </section>
      ))}
      {(learnedHere.length > 0 || hiddenHere.length > 0) && (
        <section className="mb-4" aria-label="From earlier requests" data-testid="std-evidence-learned">
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide" style={{ color: "var(--ink-3)" }}>
            From your earlier requests
          </h3>
          <ul className="flex flex-col gap-1">{learnedHere.map(row)}</ul>
          {hiddenHere.length > 0 && (
            <button
              type="button"
              className="mt-1 text-[12px] underline"
              style={{ color: "var(--ink-3)" }}
              onClick={() => setShowHidden(!showHidden)}
              data-testid="std-evidence-show-hidden"
            >
              {showHidden ? "Stop showing hidden options" : `Show ${hiddenHere.length} hidden option${hiddenHere.length === 1 ? "" : "s"}`}
            </button>
          )}
        </section>
      )}
      <div
        className="sticky bottom-0 -mx-1 flex flex-wrap items-center justify-between gap-2 border-t px-1 py-2"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <span className="text-[12px]" style={{ color: "var(--ink-3)" }} data-testid="std-evidence-status" aria-live="polite">
          {added !== null ? `${added} request${added === 1 ? "" : "s"} added for ${place}` : `${chosen.length} selected`}
        </span>
        <Btn variant="primary" disabled={chosen.length === 0} onClick={confirm} data-testid="std-evidence-confirm">
          Request {chosen.length || ""} for {place}
        </Btn>
      </div>
    </div>
  );
}
