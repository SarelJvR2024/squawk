"use client";

import { useEffect, useState } from "react";
import docs from "@/data/icaoDocs.json";

/** The ICAO matrix of 28 Nov 2026 (KSIA_Audit_Matrix_28Nov2026_ICAO_v3.xlsx,
 *  columns K–P), one record per check. Fetched on first use like the reference
 *  map so it stays out of the first bundle. Read-only; the register's own
 *  `basis` text is unchanged and still shown. */
export interface IcaoSection {
  doc: string;
  refs: string;
  file: string | null;
}
export interface IcaoSpec {
  ref: string;
  kind: string; // "Standard (shall)", "Recommended Practice (should)", "Guidance", …
  text: string;
}
export interface IcaoMatrixEntry {
  rel: string; // "Direct: …", "Supporting: …", "Guidance only: …", "None identified …"
  secs: IcaoSection[];
  specs: IcaoSpec[];
  caution: string;
  change: string;
  measure: string;
}

let cache: Record<string, IcaoMatrixEntry> | null = null;
let inflight: Promise<Record<string, IcaoMatrixEntry>> | null = null;

export function loadIcaoMatrix(): Promise<Record<string, IcaoMatrixEntry>> {
  if (cache) return Promise.resolve(cache);
  inflight ??= import("@/data/icaoMatrix.json").then((m) => {
    cache = m.default as unknown as Record<string, IcaoMatrixEntry>;
    return cache;
  });
  return inflight;
}

export function useIcaoMatrix(): Record<string, IcaoMatrixEntry> | null {
  const [m, setM] = useState(cache);
  useEffect(() => {
    let live = true;
    loadIcaoMatrix().then((x) => live && setM(x));
    return () => {
      live = false;
    };
  }, []);
  return m;
}

/** The kind of ICAO relevance, for the badge: Direct, Supporting, Guidance only,
 *  Management system, or None. */
export function relevanceKind(rel: string): "Direct" | "Supporting" | "Guidance only" | "Management system" | "None" {
  const k = rel.split(":")[0].trim();
  return k === "Direct" || k === "Supporting" || k === "Guidance only" || k === "Management system" ? k : "None";
}

/** Drive links for the ICAO documents we hold (the "ICAO Organised" folder in
 *  the audit team's Drive). They open for people signed in with access; the
 *  copies are read-and-cite only — see `ICAO_COPY_NOTE`. */
export interface IcaoDocFile {
  match: string;
  label: string;
  id: string;
  folder: boolean;
}
export const ICAO_DOCS = docs as IcaoDocFile[];

export function icaoViewUrl(d: { id: string; folder: boolean }): string {
  return d.folder ? `https://drive.google.com/drive/folders/${d.id}` : `https://drive.google.com/file/d/${d.id}/view`;
}
export function icaoDownloadUrl(d: { id: string }): string {
  return `https://drive.google.com/uc?export=download&id=${d.id}`;
}
export function icaoDocById(id: string | null): IcaoDocFile | null {
  return (id && ICAO_DOCS.find((d) => d.id === id)) || null;
}

export const ICAO_COPY_NOTE =
  "ICAO texts are copyrighted. These are our reading copies — read and cite the clause and edition; do not print, republish or hand them to ACSA.";

/** Group the specifications by document so a long list is readable: the
 *  Annex 14 clauses together, then each manual. */
export function groupSpecs(specs: IcaoSpec[]): { doc: string; items: IcaoSpec[] }[] {
  const out = new Map<string, IcaoSpec[]>();
  for (const s of specs) {
    const doc = s.ref.startsWith("A14") ? "Annex 14 Vol I" : s.ref.replace(/\s(Ch|Sec|§|\d).*$/, "").trim() || "Other";
    out.set(doc, [...(out.get(doc) ?? []), s]);
  }
  return Array.from(out, ([doc, items]) => ({ doc, items }));
}
