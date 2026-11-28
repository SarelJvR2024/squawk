"use client";

/** FIND AND MERGE DUPLICATES — Sarel, 28 Nov 2026. A tool on the Triage page,
 *  one discipline at a time (or all, one after the other). The model reads
 *  every finding in a discipline and proposes clusters that record the SAME
 *  defect twice; for each it names the one to keep, writes the merged wording,
 *  and says what to do with the photographs. Nothing changes until Merge, and
 *  every merge can be undone (store.undoMerge). Without a model the same
 *  screen runs on a simple wording-overlap rule.
 *
 *  What happens to the photographs — the recommendation, in the dialog too:
 *  every photograph and voice note moves to the kept finding with its caption,
 *  place and time; only the very same stored file is dropped; look-alikes are
 *  kept because only a person looking can tell a repeat from a second angle. */

import { useMemo, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { Pill } from "@/components/ui/primitives";
import { IconSpark } from "@/components/ui/icons";
import { assist, useAssistAvailable } from "@/lib/assist";
import { entity as entityOf } from "@/lib/programme";
import { checkRefOf } from "@/lib/reportText";
import { useStore } from "@/lib/store";
import {
  bodyOf,
  buildDedupeContext,
  localClusters,
  mergePatch,
  parseDedupe,
  photoSummary,
  type DedupeCluster,
} from "@/lib/dedupe";
import type { Check, Finding } from "@/lib/types";

const MAX_PER_CALL = 60;
const DISMISS_KEY = "squawk-dedupe-dismissed";

const readDismissed = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]"));
  } catch {
    return new Set();
  }
};
const saveDismissed = (s: Set<string>) => {
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...s]));
  } catch {
    /* private window: the dismissal just lasts until the page closes */
  }
};
const keyOf = (c: DedupeCluster) => [...c.members].sort().join("|");

interface Card {
  cluster: DedupeCluster;
  discipline: string;
  keep: string;
  text: string;
  merged?: number; /* the MergeRecord.at, once merged */
}

export default function DuplicateFinder({
  findings,
  entityCode,
  checksById,
}: {
  findings: Finding[];
  entityCode: string;
  checksById: Map<string, Check>;
}) {
  const aiOn = useAssistAvailable();
  const mergeFindings = useStore((s) => s.mergeFindings);
  const undoMerge = useStore((s) => s.undoMerge);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState("");
  const [running, setRunning] = useState(false);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  const live = useMemo(() => findings.filter((f) => !f.deletedAt), [findings]);
  const byDiscipline = useMemo(() => {
    const m = new Map<string, Finding[]>();
    for (const f of live) m.set(f.discipline || "No discipline", [...(m.get(f.discipline || "No discipline") ?? []), f]);
    return [...m.entries()].filter(([, fs]) => fs.length >= 2).sort((a, b) => a[0].localeCompare(b[0]));
  }, [live]);
  const byId = useMemo(() => new Map(live.map((f) => [f.id, f])), [live]);

  async function scan() {
    setRunning(true);
    setNotes([]);
    setDismissed(readDismissed());
    const out: Card[] = [];
    const msgs: string[] = [];
    const targets = byDiscipline.filter(([d]) => !scope || d === scope);
    for (const [discipline, fs] of targets) {
      /* A very large discipline is split by asset system so one call stays
         readable; a duplicate recorded under two different systems is then
         only caught by the rule-based pass, which says so below. */
      const chunks: Finding[][] =
        fs.length <= MAX_PER_CALL
          ? [fs]
          : [...fs.reduce((m, f) => m.set(f.system || "", [...(m.get(f.system || "") ?? []), f]), new Map<string, Finding[]>()).values()];
      for (const chunk of chunks) {
        if (chunk.length < 2) continue;
        let clusters: DedupeCluster[] = [];
        if (aiOn) {
          try {
            const raw = await assist(
              "dedupe",
              buildDedupeContext({ airport: entityOf(entityCode).name, discipline, findings: chunk, checksById })
            );
            clusters = parseDedupe(raw, chunk);
          } catch (e) {
            msgs.push(`${discipline}: the assistant was unavailable (${e instanceof Error ? e.message : "error"}); used the wording-overlap rule instead.`);
            clusters = localClusters(chunk);
          }
        } else {
          clusters = localClusters(chunk);
        }
        for (const c of clusters) out.push({ cluster: c, discipline, keep: c.keep, text: c.mergedText });
      }
    }
    if (!aiOn) msgs.push("The assistant is not switched on for this deployment, so these come from a wording-overlap rule only. It misses duplicates that are worded differently.");
    if (fs0(targets) === 0) msgs.push("No discipline has two or more findings to compare.");
    setNotes(msgs);
    setCards(out);
    setRunning(false);
  }
  const fs0 = (t: [string, Finding[]][]) => t.length;

  const visible = (cards ?? []).filter((c) => c.merged || !dismissed.has(keyOf(c.cluster)));

  function doMerge(i: number) {
    const c = cards?.[i];
    if (!c || c.merged) return;
    const keep = byId.get(c.keep);
    const members = c.cluster.members.map((id) => byId.get(id)).filter((f): f is Finding => !!f);
    if (!keep || members.length < 2) return;
    const patch = mergePatch(keep, members, c.text);
    const ok = mergeFindings(c.keep, members.filter((m) => m.id !== c.keep).map((m) => m.id), patch);
    if (ok) {
      /* The record's own timestamp is the handle for undo. */
      const rec = useStore.getState().findings.find((f) => f.id === c.keep)?.mergedFrom?.slice(-1)[0];
      setCards((cs) => cs && cs.map((x, k) => (k === i ? { ...x, merged: rec?.at ?? Date.now() } : x)));
    }
  }
  function doUndo(i: number) {
    const c = cards?.[i];
    if (!c?.merged) return;
    if (undoMerge(c.keep, c.merged)) setCards((cs) => cs && cs.map((x, k) => (k === i ? { ...x, merged: undefined } : x)));
  }
  function dismiss(i: number) {
    const c = cards?.[i];
    if (!c) return;
    const next = new Set(dismissed);
    next.add(keyOf(c.cluster));
    setDismissed(next);
    saveDismissed(next);
  }
  const confident = (cards ?? []).map((c, i) => ({ c, i })).filter(({ c }) => !c.merged && !dismissed.has(keyOf(c.cluster)) && c.cluster.kind === "duplicate" && c.cluster.confidence === "high");
  function mergeConfident() {
    confident.forEach(({ i }) => doMerge(i));
  }

  const tone = (x: string) => (x === "high" ? "good" : x === "medium" ? "warn" : "neutral");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={byDiscipline.length === 0}
        title={byDiscipline.length === 0 ? "No discipline has two findings yet" : "Find findings that record the same defect twice"}
        className="flex h-[30px] items-center gap-[5px] whitespace-nowrap rounded-[8px] border px-3 text-[11.5px] font-semibold disabled:opacity-50"
        style={{ borderColor: "var(--acc)", color: "var(--acc)", background: "var(--panel)" }}
      >
        <IconSpark width={12} height={12} /> Find duplicates
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Find duplicate findings"
        subtitle="Per discipline. Nothing changes until you press Merge, and every merge can be undone."
        wide
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              aria-label="Discipline to check"
              className="h-[32px] rounded-[8px] border px-2 text-[12px]"
              style={{ borderColor: "var(--line-2)", background: "var(--panel)", color: "var(--ink)" }}
            >
              <option value="">All disciplines ({byDiscipline.length})</option>
              {byDiscipline.map(([d, fs]) => (
                <option key={d} value={d}>{d} ({fs.length})</option>
              ))}
            </select>
            <button
              type="button"
              onClick={scan}
              disabled={running || byDiscipline.length === 0}
              className="h-[32px] rounded-[8px] px-3 text-[12px] font-semibold text-white disabled:opacity-60"
              style={{ background: "var(--acc)" }}
            >
              {running ? "Checking…" : cards ? "Check again" : aiOn ? "Check with AI" : "Check for duplicates"}
            </button>
            {confident.length > 0 && (
              <button
                type="button"
                onClick={mergeConfident}
                className="h-[32px] rounded-[8px] border px-3 text-[12px] font-semibold"
                style={{ borderColor: "var(--acc)", color: "var(--acc)" }}
              >
                Merge all {confident.length} high-confidence duplicate{confident.length > 1 ? "s" : ""}
              </button>
            )}
          </div>

          <div className="rounded-[8px] border px-3 py-2 text-[11.5px]" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink-3)" }}>
            <b style={{ color: "var(--ink-2)" }}>Photographs and voice notes:</b> all of them move to the finding you keep, with their captions, places and times, and nothing is deleted. Only the very same stored file is dropped. Look-alike photos are kept, because only a person looking can tell a repeat from a second angle; remove repeats by hand on the kept finding.
          </div>

          {notes.map((n) => (
            <div key={n} className="text-[11.5px]" style={{ color: "var(--ink-3)" }}>{n}</div>
          ))}

          {cards && visible.length === 0 && !running && (
            <div className="py-6 text-center text-[12.5px]" style={{ color: "var(--ink-3)" }}>No duplicates found{scope ? ` in ${scope}` : ""}.</div>
          )}

          {visible.map((c) => {
            const i = (cards ?? []).indexOf(c);
            const mem = c.cluster.members.map((id) => byId.get(id)).filter((f): f is Finding => !!f);
            const ps = photoSummary(mem);
            const moving = mem.filter((m) => m.id !== c.keep);
            const mv = photoSummary(moving);
            return (
              <div key={keyOf(c.cluster)} className="rounded-[10px] border p-3" style={{ borderColor: "var(--line)", background: "var(--panel)", opacity: c.merged ? 0.8 : 1 }}>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={c.cluster.kind === "duplicate" ? "accent" : "warn"}>{c.cluster.kind === "duplicate" ? "Duplicate" : "Same pattern, different places"}</Pill>
                  <Pill tone={tone(c.cluster.confidence)}>{c.cluster.confidence} confidence</Pill>
                  <Pill tone="neutral">{c.discipline}</Pill>
                  <span className="text-[10.5px]" style={{ color: "var(--ink-4)" }}>{c.cluster.source === "ai" ? "AI" : "Wording rule"}</span>
                </div>
                {c.cluster.reason && <div className="mt-1 text-[11.5px]" style={{ color: "var(--ink-3)" }}>{c.cluster.reason}</div>}
                {c.cluster.kind === "same-pattern" && (
                  <div className="mt-1 text-[11.5px] font-semibold" style={{ color: "var(--warn, #8a5a00)" }}>Recommended: keep these separate. Merging would lose the individual locations.</div>
                )}

                <div className="mt-2 flex flex-col gap-1.5">
                  {mem.map((f) => {
                    const chk = f.checkId ? checksById.get(f.checkId) : undefined;
                    const np = (f.attachments ?? []).filter((a) => a.kind === "photo").length;
                    return (
                      <label key={f.id} className="flex cursor-pointer items-start gap-2 rounded-[8px] border px-2 py-1.5 text-[12px]" style={{ borderColor: c.keep === f.id ? "var(--acc)" : "var(--line)" }}>
                        <input
                          type="radio"
                          name={`keep-${i}`}
                          checked={c.keep === f.id}
                          disabled={!!c.merged}
                          onChange={() => setCards((cs) => cs && cs.map((x, k) => (k === i ? { ...x, keep: f.id } : x)))}
                          className="mt-[3px]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10.5px]" style={{ color: "var(--ink-4)" }}>
                            {c.keep === f.id ? "KEEP" : "MERGE IN"} · {f.system || "no asset system"} · {chk ? `Check ${checkRefOf(chk.id)}` : "not linked to a check"} · {np} photo{np === 1 ? "" : "s"}
                          </span>
                          <span className="block">{bodyOf(f).slice(0, 260)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                <label className="mt-2 block text-[10.5px] font-semibold" style={{ color: "var(--ink-3)" }}>
                  Merged wording (edit before merging)
                  <textarea
                    value={c.text}
                    disabled={!!c.merged}
                    onChange={(e) => setCards((cs) => cs && cs.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))}
                    rows={3}
                    className="mt-1 w-full rounded-[8px] border p-2 text-[12.5px] font-normal"
                    style={{ borderColor: "var(--line-2)", background: "var(--bg)", color: "var(--ink)" }}
                  />
                </label>

                <div className="mt-1 text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                  <b style={{ color: "var(--ink-2)" }}>Photos:</b>{" "}
                  {ps.photos + ps.voice === 0
                    ? "none on these findings."
                    : `${mv.photos} photo${mv.photos === 1 ? "" : "s"} and ${mv.voice} voice note${mv.voice === 1 ? "" : "s"} move to the kept finding${ps.sameFile ? `; ${ps.sameFile} identical file${ps.sameFile === 1 ? " is" : "s are"} dropped` : ""}.`}
                  {c.cluster.photoAdvice ? ` ${c.cluster.photoAdvice}` : ""}
                </div>
                <div className="mt-1 text-[10.5px]" style={{ color: "var(--ink-4)" }}>
                  Root causes and impacts are combined, the most urgent timeline is kept, and the audit check link is kept.
                </div>

                <div className="mt-2 flex flex-wrap gap-2">
                  {c.merged ? (
                    <>
                      <span className="self-center text-[12px] font-semibold" style={{ color: "var(--good, #1d6b3a)" }}>Merged</span>
                      <button type="button" onClick={() => doUndo(i)} className="h-[30px] rounded-[8px] border px-3 text-[12px] font-semibold" style={{ borderColor: "var(--line-2)", color: "var(--ink-2)" }}>
                        Undo merge
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => doMerge(i)} className="h-[30px] rounded-[8px] px-3 text-[12px] font-semibold text-white" style={{ background: "var(--acc)" }}>
                        {c.cluster.kind === "duplicate" ? `Merge ${mem.length} into one` : `Merge anyway`}
                      </button>
                      <button type="button" onClick={() => dismiss(i)} className="h-[30px] rounded-[8px] border px-3 text-[12px] font-semibold" style={{ borderColor: "var(--line-2)", color: "var(--ink-2)" }}>
                        Not duplicates
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
