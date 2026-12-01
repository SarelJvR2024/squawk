/** STANDARD EVIDENCE BY DISCIPLINE — a generic menu of what an audit usually
 *  asks ACSA for, so it can be picked from rather than typed again for every
 *  airport.
 *
 *  Built from the register itself (src/data/checks.json): each discipline's
 *  most-cited ACSA procedures, and the ICAO documents the check `basis` column
 *  names (Annex 14, Doc 9137 Pt 9, Doc 9157, Doc 9859 …). No ICAO clause
 *  numbers are quoted — only the documents the register already cites. It is a
 *  starting menu, not a requirement: the auditor ticks what applies at this
 *  airport and nothing is requested until they confirm.
 *
 *  Import-light on purpose (no store, no register) so the suite can load it. */

import type { EvidenceItem } from "./types";

export interface StandardEvidenceItem {
  /** Stable id: a request already logged is matched by title, but the id lets
   *  the picker keep a tick across a re-render. */
  id: string;
  title: string;
  /** ACSA procedure codes and ICAO documents this rests on. */
  basis: string;
  /** Set on items learned from earlier requests: the discipline to file it
   *  under, or null for "every discipline". Absent on the built-in list. */
  scope?: string | null;
}

export interface StandardEvidenceGroup {
  /** Matches the register's discipline name, or "All disciplines". */
  discipline: string;
  items: StandardEvidenceItem[];
}

export const COMMON = "All disciplines";

const i = (id: string, title: string, basis: string): StandardEvidenceItem => ({ id, title, basis });

export const STANDARD_EVIDENCE: StandardEvidenceGroup[] = [
  {
    discipline: COMMON,
    items: [
      i("all-1", "Current issue and revision list of the ACSA procedures in scope", "ACSA document register"),
      i("all-2", "Appointment letters and competence / training matrix for maintenance staff and contractors", "ACSA S010 002M, S010 001M"),
      i("all-3", "Asset register and maintenance plan, with the last 12 months of completed job cards", "ACSA D060 016M; ICAO Doc 9137 Pt 9"),
      i("all-4", "Open defect and backlog log, with corrective-action close-out", "ACSA maintenance procedures"),
      i("all-5", "Incident and near-miss log with investigation outcomes", "ACSA S010 013M"),
      i("all-6", "Contractor SLAs and permit-to-work records", "ACSA S010 011M, S010 003WI"),
      i("all-7", "Management review minutes and maintenance KPI reports", "ACSA procedures"),
    ],
  },
  {
    discipline: "Electrical",
    items: [
      i("ele-1", "DoEL registered-person certificates and AGL series-circuit training records", "ACSA D060 001M, D060 023M"),
      i("ele-2", "Certificates of Compliance (SANS 10142) for each installation", "ACSA D060 004M; SANS 10142"),
      i("ele-3", "AGL inspection, photometric and constant-current regulator test records", "ACSA D060 001M; ICAO Annex 14, Doc 9157"),
      i("ele-4", "Generator and UPS load-test, changeover-time and fuel logs", "ACSA D060 006M, D118MAN; ICAO Annex 14"),
      i("ele-5", "Switchgear, substation and transformer maintenance and test records (earth, insulation, thermography, oil, SF6)", "ACSA D060 018M, D119MAN, D060 023M"),
      i("ele-6", "Single-line diagrams, as-builts and protection settings", "ACSA D060 023M"),
      i("ele-7", "Power outage management plan and outage log", "ACSA D060 019M"),
      i("ele-8", "ILS, AWOS and emergency lighting test records", "ICAO Annex 10, Annex 14"),
    ],
  },
  {
    discipline: "Mechanical",
    items: [
      i("mec-1", "Fire pump, hydrant, hose reel and extinguisher inspection and flow-test records", "ACSA D080 002M"),
      i("mec-2", "Fuel depot and reticulation: tank and pipe integrity tests, leak detection, bund checks, stock reconciliation, spill plan", "ACSA D060 021M"),
      i("mec-3", "Baggage handling, people mover, boarding bridge and lift statutory inspection certificates", "ACSA D060 002M, D080 020M, D080 017M"),
      i("mec-4", "HVAC maintenance records, air quality and legionella tests", "ACSA D080 025M"),
      i("mec-5", "Pump set and water treatment maintenance records, with sample results", "ACSA D080 022M"),
      i("mec-6", "Pressure vessel, lifting equipment and façade-access certificates", "ACSA D060 004M, D080 017M"),
      i("mec-7", "Safe work procedures and lock-out / tag-out records", "ACSA S010 003WI"),
    ],
  },
  {
    discipline: "Civil",
    items: [
      i("civ-1", "Daily and periodic runway, taxiway and apron inspection logs, with defects raised", "ACSA D060 014M, B090 001M; ICAO Annex 14, Doc 9137"),
      i("civ-2", "Friction test results and corrective-maintenance records", "ACSA D060 010; ICAO Annex 14, Doc 9157"),
      i("civ-3", "Pavement strength (PCN) assessment and last pavement condition survey", "ICAO Annex 14, Doc 9157"),
      i("civ-4", "Markings and visual aids condition and repaint records", "ACSA D060 009M; ICAO Annex 14"),
      i("civ-5", "Stormwater drainage inspection and cleaning records", "ACSA D060 012M"),
      i("civ-6", "Vegetation, wildlife and FOD sweeping logs", "ACSA D060 005M, D060 007M"),
      i("civ-7", "Obstacle survey and obstacle limitation surface records", "ACSA D060 015M; ICAO Annex 14"),
      i("civ-8", "Perimeter fence inspection records", "ACSA civil maintenance procedures"),
    ],
  },
  {
    discipline: "Building & Facilities",
    items: [
      i("bfm-1", "Building condition survey and planned maintenance schedule", "ACSA D080 028M"),
      i("bfm-2", "Structural and façade inspections; roof and waterproofing records", "ACSA D080 028M"),
      i("bfm-3", "Sewer, potable water and stormwater maintenance and test records", "ACSA D080 019M, D080 014M, D060 012M"),
      i("bfm-4", "Waste management plan and waste-disposal manifests", "ACSA T050 002M"),
      i("bfm-5", "Wastewater monitoring results", "ACSA T050 005M"),
      i("bfm-6", "Soft services (cleaning, landscaping) contracts and audits", "ACSA D060 003M"),
      i("bfm-7", "Statutory certificates: occupancy, electrical, gas, lifts", "ACSA D060 004M"),
      i("bfm-8", "Accessibility and signage review", "ACSA D080 028M"),
    ],
  },
  {
    discipline: "Energy & Demand Management",
    items: [
      i("edm-1", "Energy efficiency plan and targets, with monthly consumption against them", "ACSA D100MAN"),
      i("edm-2", "Meter register, calibration records, and billing / tariff reconciliations", "ACSA D100MAN"),
      i("edm-3", "Solar PV and energy storage commissioning, performance and maintenance records", "ACSA D100MAN, D118MAN"),
      i("edm-4", "Notified maximum demand (NMD) records", "ACSA D100MAN"),
      i("edm-5", "BMS and controls settings and alarm logs", "ACSA D100MAN"),
      i("edm-6", "Integrated environmental management policy, emissions and water records", "ACSA T010 001P; ICAO Annex 16, Doc 9889"),
      i("edm-7", "Green building certification", "ACSA D100MAN"),
    ],
  },
  {
    discipline: "Process Safety & Risk",
    items: [
      i("psr-1", "OHS Act statutory appointments and training records", "ACSA S010 001M, S010 002M"),
      i("psr-2", "Hazard identification and risk assessment register, and the major hazard installation (MHI) risk assessment for the fuel farm", "ACSA B170 001M, D060 021M"),
      i("psr-3", "Hazardous chemical inventory, SDS and storage inspections", "ACSA T050 003M"),
      i("psr-4", "Emergency plan, drill and exercise records", "ACSA emergency preparedness; ICAO Annex 14, Doc 9859"),
      i("psr-5", "Fire safety management and fire equipment records", "ACSA D080 002M"),
      i("psr-6", "Hot-work permits, contractor induction and permit records", "ACSA S010 002WI, S010 011M"),
      i("psr-7", "Incident and near-miss reports with investigation outcomes", "ACSA S010 013M"),
      i("psr-8", "Safety management system documents", "ICAO Doc 9859, Annex 19"),
    ],
  },
];

/** The groups the picker shows for a discipline: the common list first, then
 *  that discipline's own. An unknown discipline gets the common list only. */
export function groupsFor(discipline: string): StandardEvidenceGroup[] {
  const own = STANDARD_EVIDENCE.find((g) => g.discipline === discipline);
  const common = STANDARD_EVIDENCE.find((g) => g.discipline === COMMON)!;
  return own && own !== common ? [common, own] : [common];
}

/** Same request already logged at this airport? Matching is on the title,
 *  case-insensitive, the way the Setup bulk import matches — so ticking the
 *  same item twice, or picking it after importing it, never duplicates. */
export function alreadyRequested(item: StandardEvidenceItem, existingTitles: string[]): boolean {
  const t = item.title.trim().toLowerCase();
  return existingTitles.some((e) => e.trim().toLowerCase() === t);
}

/** What to write for each ticked, not-yet-requested item. `discipline` is the
 *  tab it was ticked under, so the log's "By discipline" view files it there
 *  (common items stay unscoped: they belong to no single discipline). */
export function planStandardRequests(
  ticked: StandardEvidenceItem[],
  discipline: string,
  existingTitles: string[],
): { title: string; seed: { discipline?: string; notes: string } }[] {
  const seen = new Set(existingTitles.map((e) => e.trim().toLowerCase()));
  const out: { title: string; seed: { discipline?: string; notes: string } }[] = [];
  for (const it of ticked) {
    const key = it.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const common = STANDARD_EVIDENCE[0].items.some((c) => c.id === it.id);
    const scope = it.scope !== undefined ? it.scope : common ? null : discipline;
    out.push({
      title: it.title,
      seed: {
        ...(scope ? { discipline: scope } : {}),
        notes: `Standard request. Basis: ${it.basis}.`,
      },
    });
  }
  return out;
}

/* ---- THE LIST BUILDS ITSELF ----
 *
 * Sarel, 1 Dec 2026: "once new evidence is requested it becomes an option to
 * request for next sites and audits." Nothing is stored for this: the options
 * are derived from every evidence request already in the log, at any airport
 * and in any audit, that is not already in the built-in list. A request typed
 * once, imported, or ticked from this picker therefore turns up as an option
 * everywhere else the next time the sheet opens — and stops being offered at
 * the site and audit where it has already been requested. */

export interface LearnedEvidence extends StandardEvidenceItem {
  scope: string | null;
  times: number;
  lastAt: number;
  sites: string[];
}

const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

export function learnedEvidence(
  all: Pick<EvidenceItem, "title" | "entity" | "requestedAt" | "createdAt" | "discipline" | "checkIds">[],
  disciplineOfCheck: (checkId: string) => string | undefined,
): LearnedEvidence[] {
  const builtIn = new Set(STANDARD_EVIDENCE.flatMap((g) => g.items.map((x) => norm(x.title))));
  const by = new Map<string, { title: string; disc: Map<string, number>; times: number; lastAt: number; sites: Set<string> }>();
  for (const e of all) {
    const title = e.title.trim().replace(/\s+/g, " ");
    if (title.length < 6) continue;
    const key = norm(title);
    if (builtIn.has(key)) continue;
    const g = by.get(key) ?? { title, disc: new Map(), times: 0, lastAt: 0, sites: new Set<string>() };
    g.times++;
    g.lastAt = Math.max(g.lastAt, e.requestedAt ?? e.createdAt ?? 0);
    if (e.entity) g.sites.add(e.entity);
    const d = e.discipline || e.checkIds.map(disciplineOfCheck).find(Boolean);
    if (d) g.disc.set(d, (g.disc.get(d) ?? 0) + 1);
    by.set(key, g);
  }
  return [...by.entries()]
    .map(([key, g]) => {
      const top = [...g.disc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      return {
        id: `learned:${key}`,
        title: g.title,
        scope: top,
        basis: `Asked for before (${g.times}×, ${g.sites.size} site${g.sites.size === 1 ? "" : "s"})`,
        times: g.times,
        lastAt: g.lastAt,
        sites: [...g.sites],
      } as LearnedEvidence;
    })
    .sort((a, b) => b.times - a.times || b.lastAt - a.lastAt || a.title.localeCompare(b.title));
}

/** Learned options to show under one discipline tab: that discipline's own,
 *  plus those with no discipline (shown with the every-discipline list). */
export function learnedFor(learned: LearnedEvidence[], discipline: string): LearnedEvidence[] {
  return learned.filter((l) => l.scope === discipline || l.scope === null);
}
