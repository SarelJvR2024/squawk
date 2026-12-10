"use client";

import type { Compliance, Response } from "@/lib/types";
import { RESULT_LABEL, RESULT_ORDER, inspectionOf } from "@/lib/checkResults";
import { IconCheck, IconClock, IconEye, IconX } from "@/components/ui/icons";

/* THE THREE WAYS AN AUDIT CHECK IS TRACKED (Sarel, 10 Dec 2026): the
   discussion (Interview), the evidence, the inspection (Walk). Each has two
   statuses, side by side on one card:
     DONE    one big tap, so it is quick to see and to set what is finished
     RESULT  Compliant / Needs evidence / Non-compliant / Observation
   Choosing a result also marks the channel done, except Evidence + "Needs
   evidence", which by definition is not finished. Tap a chosen result again
   to clear it. Rules: docs/check-results.md. */

export type ChannelCardKey = "interview" | "evidence" | "walk";

const ICON: Record<Compliance, typeof IconCheck> = { C: IconCheck, NV: IconClock, NC: IconX, OBS: IconEye, "N/A": IconCheck };
const TONE: Record<Compliance, string> = {
  C: "var(--good)",
  NV: "var(--warn)",
  NC: "var(--bad)",
  OBS: "var(--acc)",
  "N/A": "var(--ink-3)",
};
const TONE_BG: Record<Compliance, string> = {
  C: "var(--good-bg)",
  NV: "var(--warn-bg)",
  NC: "var(--bad-bg)",
  OBS: "var(--acc-soft)",
  "N/A": "var(--neu-bg)",
};

export function ResultChip({ value, className = "" }: { value: Compliance | null; className?: string }) {
  if (!value)
    return (
      <span className={`rounded-full border px-[9px] py-[3px] text-[11px] font-semibold ${className}`} style={{ borderColor: "var(--line-2)", color: "var(--ink-3)" }}>
        Not rated yet
      </span>
    );
  const Icon = ICON[value];
  return (
    <span
      className={`inline-flex items-center gap-[5px] rounded-full border px-[9px] py-[3px] text-[11px] font-bold ${className}`}
      style={{ background: TONE_BG[value], borderColor: TONE[value], color: TONE[value] }}
    >
      <Icon width={12} height={12} />
      {RESULT_LABEL[value]}
    </span>
  );
}

function Card({
  testId,
  title,
  sub,
  done,
  na,
  result,
  onDone,
  onNA,
  onResult,
  onDetails,
  detailsLabel,
  status,
}: {
  testId: string;
  title: string;
  sub?: string;
  done: boolean;
  na: boolean;
  result: Compliance | null;
  onDone: () => void;
  onNA: () => void;
  onResult: (v: Compliance | null) => void;
  onDetails?: () => void;
  detailsLabel?: string;
  /** A small right-aligned fact about the channel ("2 of 3 received"). */
  status?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-col gap-[7px] rounded-[12px] border p-[9px]"
      style={{ borderColor: done && !na ? "var(--good-line)" : "var(--line-2)", background: na ? "var(--sunken)" : "var(--panel)", opacity: na ? 0.75 : 1 }}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[13px] font-semibold">{title}</span>
            {onDetails && (
              <button type="button" onClick={onDetails} className="text-[10.5px] font-semibold underline-offset-2 hover:underline" style={{ color: "var(--acc)" }}>
                {detailsLabel ?? "Details"}
              </button>
            )}
          </div>
          {(sub || status) && (
            <div className="truncate text-[10.5px]" style={{ color: "var(--ink-4)" }}>
              {[sub, status].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onDone}
          aria-pressed={done && !na}
          aria-label={`${title} done`}
          disabled={na}
          className="flex min-h-[38px] shrink-0 items-center gap-[6px] rounded-full border-[1.5px] px-[12px] text-[12px] font-bold transition-[var(--t)] active:translate-y-[1px] disabled:opacity-40"
          style={
            done && !na
              ? { background: "var(--good-bg)", borderColor: "var(--good)", color: "var(--good)" }
              : { background: "transparent", borderColor: "var(--line-3, var(--line-2))", color: "var(--ink-3)" }
          }
        >
          <IconCheck width={15} height={15} />
          {done && !na ? "Done" : "Not done"}
        </button>
        <button
          type="button"
          onClick={onNA}
          aria-pressed={na}
          className="min-h-[38px] shrink-0 rounded-full border px-[10px] text-[10.5px] font-semibold"
          style={na ? { background: "var(--neu-bg)", borderColor: "var(--ink-3)", color: "var(--ink-2)" } : { borderColor: "var(--line-2)", color: "var(--ink-3)" }}
        >
          N/A
        </button>
      </div>
      <div role="radiogroup" aria-label={`${title} result`} className="grid grid-cols-2 gap-[4px] sm:grid-cols-4 md:grid-cols-2">
        {RESULT_ORDER.map((k) => {
          const on = result === k && !na;
          const Icon = ICON[k];
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={na}
              onClick={() => onResult(on ? null : k)}
              className="flex min-h-[40px] min-w-0 items-center justify-center gap-[4px] rounded-[9px] border px-[4px] text-center font-display text-[10.5px] leading-tight font-semibold outline-none transition-[var(--t)] active:translate-y-[1px] disabled:opacity-40"
              style={
                on
                  ? { background: TONE_BG[k], borderColor: TONE[k], color: TONE[k], fontWeight: 700, boxShadow: `inset 0 0 0 1px ${TONE[k]}` }
                  : { background: "transparent", borderColor: "var(--line-2)", color: "var(--ink-2)" }
              }
            >
              <Icon width={12} height={12} className="shrink-0" />
              <span>{RESULT_LABEL[k]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function CheckChannels({
  r,
  channels,
  evidenceDone,
  evidenceSub,
  evidenceStatusText,
  walkSub,
  onInterviewDone,
  onInterviewNA,
  onInterviewResult,
  onEvidenceDone,
  onEvidenceNA,
  onEvidenceResult,
  onEvidenceDetails,
  onWalkDone,
  onWalkNA,
  onWalkResult,
  onWalkDetails,
}: {
  r: Response;
  channels: { interview: boolean; evidence: boolean; walk: boolean };
  evidenceDone: boolean;
  evidenceSub?: string;
  evidenceStatusText?: string;
  walkSub?: string;
  onInterviewDone: () => void;
  onInterviewNA: () => void;
  onInterviewResult: (v: Compliance | null) => void;
  onEvidenceDone: () => void;
  onEvidenceNA: () => void;
  onEvidenceResult: (v: Compliance | null) => void;
  onEvidenceDetails: () => void;
  onWalkDone: () => void;
  onWalkNA: () => void;
  onWalkResult: (v: Compliance | null) => void;
  onWalkDetails: () => void;
}) {
  const n = [channels.interview, channels.evidence, channels.walk].filter(Boolean).length;
  if (n === 0) return null;
  return (
    <div
      className={`grid shrink-0 grid-cols-1 gap-[8px] border-b px-5 py-[8px] ${n === 3 ? "md:grid-cols-3" : n === 2 ? "md:grid-cols-2" : ""}`}
      style={{ borderColor: "var(--line)", background: "var(--sunken)" }}
      data-testid="check-channels"
    >
      {channels.interview && (
        <Card
          testId="channel-interview"
          title="Interview"
          sub="the discussion"
          done={!!r.interviewDone}
          na={!!r.interviewNA || r.compliance === "N/A"}
          result={r.compliance === "N/A" ? null : r.compliance}
          onDone={onInterviewDone}
          onNA={onInterviewNA}
          onResult={onInterviewResult}
        />
      )}
      {channels.evidence && (
        <Card
          testId="channel-evidence"
          title="Evidence"
          sub={evidenceSub}
          status={evidenceStatusText}
          done={evidenceDone}
          na={!!r.evidenceNA || r.evidenceStatus === "noneAvailable"}
          result={r.evidenceVerdict ?? null}
          onDone={onEvidenceDone}
          onNA={onEvidenceNA}
          onResult={onEvidenceResult}
          onDetails={onEvidenceDetails}
          detailsLabel="Status"
        />
      )}
      {channels.walk && (
        <Card
          testId="channel-walk"
          title="Walk"
          sub={walkSub ?? "the inspection"}
          done={!!r.fieldDoneAt}
          na={!!r.walkNA}
          result={inspectionOf(r) === "N/A" ? null : inspectionOf(r)}
          onDone={onWalkDone}
          onNA={onWalkNA}
          onResult={onWalkResult}
          onDetails={onWalkDetails}
          detailsLabel="Notes"
        />
      )}
    </div>
  );
}
