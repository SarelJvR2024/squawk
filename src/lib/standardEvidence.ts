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
      i("ele-9", "Submit one example of one resource registration certificate and the same resource's training certificate for AGL", "ACSA request wording (Mike rewording)"),
      i("ele-10", "Submit one approved AGL as-built circuit used by maintenance and operating staff, with reference to Annex 14", "ACSA request wording (Mike rewording)"),
      i("ele-11", "Provide the COC for the original installation. A copy will suffice, with the original presented at the site meeting", "ACSA request wording (Mike rewording)"),
      i("ele-12", "Provide records of the last 2 months of data for the electrical test, which includes: (a) daily inspection log, (b) the 4-weekly test report, (c) 1 monthly report", "ACSA request wording (Mike rewording)"),
      i("ele-13", "(1) Provide the last two months of the on-load changeover report indicating measured changeover time. (2) Confirm the lighting category applicable and indicate the changeover time. (3) Confirm if within limits and, if not, whether any corrective actions were taken", "ACSA request wording (Mike rewording)"),
      i("ele-14", "(1) Confirm the airport's approved serviceability target for airport lights. (2) Provide the % of checks carried out and alignment with that target. (3) Confirm the airport's spares holding target and actual spares holding, and the reason if the target is not met", "ACSA request wording (Mike rewording)"),
      i("ele-15", "Provide the asset management plan indicating planned replacement. If there is no plan, provide the practice followed for replacement, whether any predictive maintenance is taking place, and whether it is included in the maintenance budget", "ACSA request wording (Mike rewording)"),
      i("ele-16", "Provide the last month's test reports, such as photometric and switchover test reports, indicating test locations, frequency of inspections and results", "ACSA request wording (Mike rewording)"),
      i("ele-17", "Site visit observation: confirm that current single-line diagrams are displayed in each switch room, and that a protection grading/settings study is available and applied", "ACSA request wording (Mike rewording); site visit observation"),
      i("ele-18", "Site visit observation: (1) confirm no abnormal operating conditions are currently present (equipment failure, outages, etc.). (2) Confirm any variance from the design operating conditions, such as open points marked on the SLD. (3) Confirm any known equipment close to the manufacturer's recommended operating limits", "ACSA request wording (Mike rewording); site visit observation"),
      i("ele-19", "Provide current (within 12 months) SF6/vacuum functional, continuity, contact resistance, and speed/timing test certificates per MV breaker, each showing measured values (not a bare pass/fail) and referencing the breaker serial number physically installed", "ACSA request wording (Mike rewording)"),
      i("ele-20", "(1) Provide the MV switchgear functional tests carried out within the last year, with copies of the test certificates. (2) Confirm any previous audit findings have been closed out", "ACSA request wording (Mike rewording)"),
      i("ele-21", "Please confirm if there is a project for assets to be replaced that are greater than 30 years old", "ACSA request wording (Mike rewording)"),
      i("ele-22", "(1) Provide inspection reports for transformers (ACSA or service provider). (2) Provide UPS inspection reports (ACSA or service provider). (3) If new UPS and transformers were purchased, do they follow the current ACSA specifications? (4) Are there separate rooms for UPS, transformers, MV switchgear and the AGL system? If not, highlight which areas. (5) Is there restricted access to each area?", "ACSA request wording (Mike rewording)"),
      i("ele-23", "(1) Confirm rodent traps / pest control are in place outdoors and indoors in all electrical rooms. (2) Confirm if any temperature/humidity monitoring is done to control the fans automatically. (3) If manual, what is the process to switch fans on and off for ventilation? (4) Provide the maintenance procedure and frequency of checks to keep drains clean. (5) Confirm corrosion protection is part of the maintenance procedures and provide a copy of the procedure specific to the airport", "ACSA request wording (Mike rewording)"),
      i("ele-24", "(1) Confirm that no new equipment has changed the design spacing for MV/HV and, if so, whether the spacing is within design tolerances for the switchgear. (2) Confirm areas where this is not the case and provide the corrective measures made to resolve the spacing", "ACSA request wording (Mike rewording)"),
      i("ele-25", "(1) Confirm the SLDs are displayed in the substations. (2) Confirm the SLD in each substation is the latest and is signed off", "ACSA request wording (Mike rewording)"),
      i("ele-26", "Provide all transformer test records and periodic checks for the last year", "ACSA request wording (Mike rewording)"),
      i("ele-27", "(1) Confirm if there is any underground fuel pipework supplying generators. (2) If so, provide the tests for the last period undertaken", "ACSA request wording (Mike rewording)"),
      i("ele-28", "(1) Confirm if acoustic tests have been done for all areas with rotating machinery in the last year and, if not, when the last ones were done. (2) Confirm if you have any test records and submit them", "ACSA request wording (Mike rewording)"),
      i("ele-29", "(1) Confirm which generators have a fire cut-off isolation valve. (2) Confirm if there is a registered project to fit all generators with the valve, and its completion date", "ACSA request wording (Mike rewording)"),
      i("ele-30", "Provide all generator records for the last year: at least records that confirm parameters such as on-load and off-load tests, run hours logged and fuel consumption for all generators", "ACSA request wording (Mike rewording)"),
      i("ele-31", "(1) Confirm if the ATS test was done in the last year. (2) Provide tests of the AGL generator ATS indicating switchover time. (3) Confirm if within the ICAO switch time for AGL critical loads", "ACSA request wording (Mike rewording)"),
      i("ele-32", "All generators: (1) confirm if all day and bulk tanks have containment. (2) Confirm if all level indicators are working. (3) Confirm whether there are currently leaks and whether any are being repaired", "ACSA request wording (Mike rewording)"),
      i("ele-33", "(1) Provide a copy of the last oil test results. (2) Confirm if any abnormalities were found and whether they have been addressed", "ACSA request wording (Mike rewording)"),
      i("ele-34", "(1) Provide copies of preventive-maintenance plans and work orders. (2) Provide the last period's tests done on transformers. (3) Confirm the transformers are loaded as per design and never overloaded", "ACSA request wording (Mike rewording)"),
      i("ele-35", "(1) Are the UPS alarms checked and monitored? (2) Is there a service level agreement that monitors and records the alarms? (3) Are the alarms recorded electronically and remotely, or only locally? (4) Who checks the alarms and what is the corrective action procedure? (5) Provide samples of tests done on the UPS and the alarm list where available for the critical UPSs", "ACSA request wording (Mike rewording)"),
      i("ele-36", "(1) Provide sample records taken over the last 6 months for the ILS calibration. (2) Confirm the frequency of the test and whether it is in line with the airport's procedure", "ACSA request wording (Mike rewording)"),
      i("ele-37", "(1) Provide examples from the last year where corrective action was required. (2) Provide the test and corrective action reports for each incident", "ACSA request wording (Mike rewording)"),
      i("ele-38", "(1) Provide the lux levels used for each area (the airport's own, if any, with a copy). (2) Provide the latest calibration certificates for each area. (3) Confirm corrective action. (4) If a project is ongoing to replace all lighting with energy-efficient lighting, advise if a new lux level design was carried out and provide a copy of the study if available", "ACSA request wording (Mike rewording)"),
      i("ele-39", "Provide tests for all emergency lighting indicating failure rate and corrective action, monthly and annual, for some of the emergency lighting", "ACSA request wording (Mike rewording)"),
      i("ele-40", "Provide the fire certificates and the latest inspection tests for fire detection panels and gas suppression, with copies for critical areas such as substations", "ACSA request wording (Mike rewording)"),
      i("ele-41", "(1) Provide the latest test records for lightning protection. (2) Provide the latest tests for bonding in all areas. (3) Is there a project ongoing to repair lightning protection and bonding where tests have failed? (4) Is it a replacement or a new design?", "ACSA request wording (Mike rewording)"),
      i("ele-42", "Confirm that all electrical staff are trained and provide a sample of key personnel certificates if issued, or attendance records", "ACSA request wording (Mike rewording)"),
      i("ele-43", "Confirm if LV upgrades were done and provide samples of updated SLDs and COC certificates of the new work", "ACSA request wording (Mike rewording)"),
      i("ele-44", "Confirm all electrical rooms have the necessary signage of OSH statutory notices", "ACSA request wording (Mike rewording)"),
      i("ele-45", "Physical barriers and controlled access: (1) switchgear/transformer premises must be constructed so persons cannot reach in and touch bare conductors or exposed live parts, and barriers/enclosures around live LV/MV/HV parts must be intact and correctly rated (EMR reg 6). (2) Work on live machinery is only permitted under strict controlled conditions per GMR reg 5; MV/HV plant staff and procedures should comply with ORHVS, including an authorised-persons register", "ACSA request wording (Mike rewording)"),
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
      i("edm-8", "Please provide records of latest calibration done on electricity meters", "ACSA request wording: Energy and Metering Controls"),
      i("edm-9", "Please provide the evidence that the utility bills are reconciled with main meter readings and consumption reports.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-10", "Please confirm if any abnormal consumption, losses, and unexplained variances has occurred and provide copies of corrective action or report.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-11", "Please provide calibration records for sub-metering for terminals, tenants, concessions, and leased areas.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-12", "Please provide a list of planned projects for energy-saving initiatives and equipment efficiency. Please confirm the stage of implementation of such projects.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-13", "Please confirm if the lighting management system is in place.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-14", "Please confirm lighting-control systems, timers, sensors, and building-management interfaces operate correctly if BMS available.", "ACSA request wording: Energy and Metering Controls"),
      i("edm-15", "Please provide list of projects in execution for energy reduction initiatives.", "ACSA request wording: Energy and Metering Controls"),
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
