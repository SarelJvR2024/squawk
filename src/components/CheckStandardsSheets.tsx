"use client";

import { useState } from "react";
import type { Check } from "@/lib/types";
import { useStore, useEvidenceItems } from "@/lib/store";
import { trackingStage } from "@/lib/evidence";
import { basisItems, standardEvidence } from "@/lib/standards";
import { Btn } from "@/components/ui/primitives";
import { acsaFileFor, ACSA_LIBRARY_ROOT } from "@/lib/reference";
import { readDraft, writeDraft } from "@/lib/sessionDraft";
import {
  ICAO_COPY_NOTE,
  groupSpecs,
  icaoDocById,
  icaoDownloadUrl,
  icaoViewUrl,
  relevanceKind,
  useIcaoMatrix,
} from "@/lib/icaoMatrix";

/** ICAO and the other external standards the register cites for one check.
 *  Read-only. Only what the register holds is shown: where a check cites no
 *  ICAO document it says so rather than leaving a gap that reads as "none
 *  apply". Confidence and caveat are the register's own. */
export function StandardsPanel({ check }: { check: Check }) {
  const items = basisItems(check.basis);
  const icao = items.filter((i) => i.icao);
  const other = items.filter((i) => !i.icao);
  const matrix = useIcaoMatrix();
  const m = matrix?.[check.id];
  const linkCls = "underline";
  const tone: Record<string, string> = {
    Direct: "var(--good)",
    Supporting: "var(--info, var(--ink-2))",
    "Guidance only": "var(--ink-3)",
    "Management system": "var(--info, var(--ink-2))",
    None: "var(--ink-3)",
  };
  return (
    <div className="flex flex-col gap-3">
      <section data-testid="icao-matrix">
        <div className="label-xs mb-1">ICAO matrix — what ICAO requires of this check</div>
        {!matrix ? (
          <p className="text-[12px]" style={{ color: "var(--ink-3)" }}>
            Loading…
          </p>
        ) : !m ? (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            This check is not in the ICAO matrix.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="text-[12.5px] font-semibold" style={{ color: tone[relevanceKind(m.rel)] }}>
              {relevanceKind(m.rel) === "None" ? m.rel || "None identified" : m.rel}
            </div>
            {m.secs.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {m.secs.map((sec, i) => {
                  const f = icaoDocById(sec.file);
                  return (
                    <li
                      key={i}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-[8px] border px-[10px] py-[7px] text-[12.5px]"
                      style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
                    >
                      <span style={{ color: "var(--ink-2)" }}>
                        <b>{sec.doc}</b>: {sec.refs}
                      </span>
                      {f ? (
                        <span className="shrink-0 text-[11.5px]">
                          <a href={icaoViewUrl(f)} target="_blank" rel="noreferrer" className={linkCls}>
                            View
                          </a>
                          {!f.folder && (
                            <>
                              {" · "}
                              <a href={icaoDownloadUrl(f)} target="_blank" rel="noreferrer" className={linkCls}>
                                Download
                              </a>
                            </>
                          )}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[11px]" style={{ color: "var(--ink-3)" }}>
                          not in our library
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {m.specs.length > 0 && (
              <details className="rounded-[8px] border px-[10px] py-[7px]" style={{ borderColor: "var(--line-2)" }}>
                <summary className="cursor-pointer text-[12.5px] font-semibold">
                  What ICAO specifies ({m.specs.length})
                </summary>
                <div className="mt-1.5 flex flex-col gap-2">
                  {groupSpecs(m.specs).map((g) => (
                    <div key={g.doc}>
                      <div className="label-xs mb-0.5">{g.doc}</div>
                      <ul className="flex flex-col gap-1 text-[12.5px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
                        {g.items.map((sp, i) => (
                          <li key={i}>
                            <b>{sp.ref}</b>
                            {sp.kind && (
                              <span className="ml-1 text-[10.5px]" style={{ color: "var(--ink-3)" }}>
                                [{sp.kind}]
                              </span>
                            )}{" "}
                            {sp.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </details>
            )}
            {m.measure && (
              <div className="rounded-[8px] border px-[10px] py-[8px] text-[12.5px] leading-[1.55]" style={{ borderColor: "var(--line-2)" }}>
                <div className="label-xs mb-0.5">Measure or see on site</div>
                <div className="whitespace-pre-line" style={{ color: "var(--ink-2)" }}>
                  {m.measure}
                </div>
              </div>
            )}
            {m.caution && (
              <p className="text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                How far this was checked: {m.caution}
                {m.change ? ` ${m.change}` : ""}
              </p>
            )}
            <p className="text-[11px]" style={{ color: "var(--ink-3)" }}>
              {ICAO_COPY_NOTE}
            </p>
          </div>
        )}
      </section>
      <section data-testid="acsa-docs">
        <div className="label-xs mb-1">ACSA procedures for this check</div>
        {check.acsaDocs.length > 0 ? (
          <ul className="flex flex-col gap-1 text-[12.5px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
            {check.acsaDocs.map((d) => {
              const f = d.doc ? acsaFileFor(d.doc) : null;
              return (
                <li key={`${d.doc}-${d.clause}`}>
                  <b>{d.doc}</b> {d.title}
                  {d.clause ? ` (cl. ${d.clause})` : ""} ·{" "}
                  <a href={f ? f.url : ACSA_LIBRARY_ROOT} target="_blank" rel="noreferrer" className={linkCls}>
                    {f ? "Open folder" : "Open library"}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            No ACSA procedure is cited for this check.
          </p>
        )}
        {check.acsaRequirement && (
          <p className="mt-1.5 text-[12.5px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
            {check.acsaRequirement}
          </p>
        )}
      </section>
      <section>
        <div className="label-xs mb-1">ICAO — as the register cites it</div>
        {icao.length > 0 ? (
          <ul className="list-disc pl-4 text-[12.5px] leading-[1.7]" style={{ color: "var(--ink-2)" }}>
            {icao.map((i, n) => (
              <li key={n}>{i.text}</li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            The register cites no ICAO document for this check.
          </p>
        )}
      </section>
      <section>
        <div className="label-xs mb-1">Other standards and regulations the register cites</div>
        {other.length > 0 ? (
          <ul className="list-disc pl-4 text-[12.5px] leading-[1.7]" style={{ color: "var(--ink-2)" }}>
            {other.map((i, n) => (
              <li key={n}>{i.text}</li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            None cited.
          </p>
        )}
      </section>
      {check.basisConfidence && (
        <p className="text-[11.5px]" style={{ color: "var(--ink-3)" }}>
          How firm the citation is: {check.basisConfidence}
          {check.basisConfidence === "medium" && " — the instrument applies but the clause is cited at document level."}
        </p>
      )}
      {check.basisNote && (
        <div
          className="rounded-[8px] border px-[10px] py-[8px] text-[12.5px] leading-[1.55]"
          style={{ background: "var(--warn-bg)", borderColor: "var(--warn-line)", color: "var(--warn)" }}
        >
          {check.basisNote}
        </div>
      )}
    </div>
  );
}

/** The evidence this check is configured to ask for, what has been requested
 *  against it, and a place to ask for something specific on top. Requests
 *  made here are ordinary EvidenceItems linked to this check, so they appear
 *  on the Evidence screen and move through Requested / Received / Not
 *  available exactly like any other. */
export function EvidenceListPanel({ check }: { check: Check }) {
  const addEvidenceItem = useStore((s) => s.addEvidenceItem);
  const updateEvidenceItem = useStore((s) => s.updateEvidenceItem);
  const [editId, setEditId] = useState<string | null>(null);
  const all = useEvidenceItems();
  const linked = all.filter((e) => e.checkIds.includes(check.id));
  const standard = standardEvidence(check.evidenceExpected);
  const [text, setTextRaw] = useState(() => readDraft(`evreq.${check.id}`) ?? "");
  const setText = (v: string) => {
    setTextRaw(v);
    writeDraft(`evreq.${check.id}`, v);
  };
  const asked = (t: string) => linked.some((e) => e.title.trim().toLowerCase() === t.trim().toLowerCase());

  function request(title: string) {
    const t = title.trim();
    if (!t || asked(t)) return;
    addEvidenceItem(t, { checkIds: [check.id], system: check.system, discipline: check.discipline });
  }

  return (
    <div className="flex flex-col gap-4">
      <section>
        <div className="label-xs mb-1">Standard evidence for this check — from the register</div>
        {standard.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {standard.map((s, i) => (
              <li
                key={i}
                className="flex items-start justify-between gap-2 rounded-[8px] border px-[10px] py-[8px]"
                style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
              >
                <span className="text-[12.5px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
                  {s}
                </span>
                <Btn className="shrink-0 text-[11px]" disabled={asked(s)} onClick={() => request(s)}>
                  {asked(s) ? "Requested" : "Request"}
                </Btn>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            The register sets no standard evidence for this check.
          </p>
        )}
        {check.acsaEvidence.length > 0 && (
          <div className="mt-2">
            <div className="label-xs mb-1">Records ACSA&apos;s own documents name</div>
            <ul className="list-disc pl-4 text-[12.5px] leading-[1.7]" style={{ color: "var(--ink-2)" }}>
              {check.acsaEvidence.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section>
        <div className="label-xs mb-1">Requested on this check ({linked.length})</div>
        {linked.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {linked.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                {editId === e.id ? (
                  <input
                    autoFocus
                    value={e.title}
                    onChange={(ev) => updateEvidenceItem(e.id, { title: ev.target.value })}
                    onBlur={() => setEditId(null)}
                    onKeyDown={(ev) => ev.key === "Enter" && setEditId(null)}
                    aria-label={`Edit evidence ${e.id}`}
                    className="min-h-[36px] min-w-0 flex-1 rounded-[8px] border px-2 text-[12.5px]"
                    style={{ borderColor: "var(--line-2)", background: "var(--panel)" }}
                  />
                ) : (
                  <span>{e.title}</span>
                )}
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[10.5px]" style={{ color: "var(--ink-3)" }}>
                    {trackingStage(e)}
                  </span>
                  <button type="button" className="text-[11px] underline" onClick={() => setEditId(e.id)}>
                    Edit
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
            Nothing requested against this check yet.
          </p>
        )}
      </section>

      <section>
        <div className="label-xs mb-1">Ask for something specific</div>
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                request(text);
                setText("");
              }
            }}
            placeholder="e.g. Maintenance log for the last 12 months"
            aria-label="Additional evidence to request"
            className="min-h-[44px] min-w-0 flex-1 rounded-[8px] border px-3 text-[13px]"
            style={{ borderColor: "var(--line-2)", background: "var(--panel)" }}
          />
          <Btn
            variant="primary"
            disabled={!text.trim() || asked(text)}
            onClick={() => {
              request(text);
              setText("");
            }}
          >
            Request
          </Btn>
        </div>
        <p className="mt-1 text-[11px]" style={{ color: "var(--ink-3)" }}>
          It is added to the Evidence list, linked to this check, as Requested.
        </p>
      </section>
    </div>
  );
}
