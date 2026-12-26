import type { EvidenceItem, Finding } from "./types";
import type { Sheet, CellValue } from "./xlsx";
import {
  closureSheet,
  evidenceRequestSheet,
  findingsSheet,
  hazardsSheet,
  photographsSheet,
  registerSheet,
  summarySheet,
  systemsSheet,
  walkSheet,
  type ExportInput,
} from "./exports";
import { checksAt, priorFindingsAt } from "./register";
import { PROGRAMME_VISITS } from "./programme";
import type { AnswerLibrary } from "./types";
import type { VisitData } from "./store";

/* ALL AUDITS ON THIS DEVICE, IN ONE WORKBOOK.
 *
 *  Sarel, 26 Dec 2026: "I want to have an easy way to review all audit data in
 *  xls" and "a full export for all notes and compliance as well, so that I can
 *  confirm if they are compliant."
 *
 *  Each per-audit sheet is built by the SAME function the single-audit export
 *  uses, so a cell means exactly what it means there. This file only stacks
 *  them and puts the audit in front of every row. Two things are added that the
 *  single-audit workbook does not have, because they are what the question
 *  needs:
 *
 *   - "Compliance & notes": one row per check-point per audit with every
 *     verdict side by side (desk, field, evidence, site inspection, combined)
 *     and every note beside them (desk, field, walkabout, issues found).
 *   - "Compliant notes": the notes written on checks that are fine. Those are
 *     kept for the team and are deliberately NOT findings, so no other sheet
 *     carries them — a review of "are they compliant" that left them out would
 *     be missing the very text that says why.
 *
 *  Only the audits this device holds are here (local-first). A blank verdict
 *  means not captured, never compliant — same rule as every other export. */

/** The sheets that are about one audit's own check-points, findings and
 *  ratings. The entity-wide forms (interviews, PPE, toolbox talks…) are left
 *  out on purpose: they belong to the airport, not the audit, so stacking
 *  them per audit would repeat the same rows. */
const PER_AUDIT: ((x: ExportInput) => Sheet)[] = [
  summarySheet,
  registerSheet,
  systemsSheet,
  findingsSheet,
  hazardsSheet,
  closureSheet,
  walkSheet,
  evidenceRequestSheet,
  photographsSheet,
];

/** `Status (Sep 2026)` and `Site variant (FALE)` carry the audit in the header;
 *  stacked, they have to be one column. */
const plainHeader = (h: string) => h.replace(/^(Status|Site variant) \(.*\)$/, "$1");

export interface AuditPart {
  entity: string;
  visit: string;
  label: string;
  x: ExportInput;
  compliant: Finding[];
}

export interface AllState {
  byVisit: Record<string, VisitData>;
  findings: Finding[];
  hazards: ExportInput["hazards"];
  evidenceItems: EvidenceItem[];
}

/** Every audit the device holds data for, as export inputs. */
export function auditParts(
  s: AllState,
  library: Record<string, AnswerLibrary> | null
): AuditPart[] {
  const parts: AuditPart[] = [];
  for (const key of Object.keys(s.byVisit).sort()) {
    const slash = key.indexOf("/");
    if (slash < 1) continue;
    const entity = key.slice(0, slash);
    const visit = key.slice(slash + 1);
    const d = s.byVisit[key];
    const mine = s.findings.filter(
      (f) => f.entity === entity && f.originVisit === visit && !f.deletedAt
    );
    const hasAnything =
      Object.values(d.responses ?? {}).some(
        (r) => r.captured || r.compliance || r.fieldCompliance || r.observation
      ) || mine.length > 0;
    if (!hasAnything) continue;
    parts.push({
      entity,
      visit,
      label: PROGRAMME_VISITS.find((v) => v.id === visit)?.label ?? visit,
      compliant: mine.filter((f) => f.findingType === "compliant"),
      x: {
        entity,
        visit,
        checks: checksAt(entity),
        responses: d.responses ?? {},
        findings: mine.filter((f) => f.findingType !== "compliant"),
        hazards: (s.hazards ?? []).filter((h) => h.entity === entity && h.originVisit === visit),
        adhoc: d.adhoc ?? [],
        prior: priorFindingsAt(entity),
        verifications: d.verifications ?? {},
        systems: d.systems ?? {},
        /* Entity-wide, same as `useEvidenceItems()` for the single-audit
           export — NOT filtered by visit too: registerSheet's own evidence
           axis matches by checkId across every visit's evidence for this
           entity, same as the Review screen. photographsSheet filters its
           own photos down to `x.visit` already. */
        evidenceItems: (s.evidenceItems ?? []).filter((e) => e.entity === entity),
        library,
      },
    });
  }
  return parts;
}

const FRONT = [
  { header: "Entity", width: 8 },
  { header: "Audit", width: 14 },
];

/** Stack one named sheet from every audit, audit columns first. */
function stack(name: string, per: { part: AuditPart; sheet: Sheet }[]): Sheet {
  const first = per[0].sheet;
  const columns = [...FRONT, ...first.columns.map((c) => ({ ...c, header: plainHeader(c.header) }))];
  const rows: CellValue[][] = [];
  for (const { part, sheet } of per) {
    for (const r of sheet.rows) rows.push([part.entity, part.label, ...r]);
  }
  return { name, columns, rows };
}

/** The verdict and note columns of the register, picked out by header so the
 *  review sheet cannot drift from the register's own wording. */
const REVIEW_COLUMNS = [
  "Check",
  "Discipline",
  "Asset system",
  "Requirement",
  "Compliant when",
  "Status",
  "Evidence pending",
  "Field compliance",
  "Evidence compliance",
  "Site inspection compliance",
  "Combined compliance",
  "Where it was inspected",
  "Observation",
  "Field observation",
  "Walkabout observation",
  "Evidence requested",
  "Issues found",
  "Photos",
  "Voice notes",
  "Complete",
  "Completed by",
  "Completed at",
];

function reviewSheet(register: Sheet): Sheet {
  /* `register` is the STACKED one, so its first two columns are Entity/Audit. */
  const keep = REVIEW_COLUMNS.map((h) => register.columns.findIndex((c) => c.header === h)).filter(
    (i) => i >= 0
  );
  const pick = [0, 1, ...keep];
  return {
    name: "Compliance & notes",
    columns: pick.map((i) => register.columns[i]),
    rows: register.rows.map((r) => pick.map((i) => r[i])),
  };
}

function compliantSheet(parts: AuditPart[]): Sheet {
  const rows: CellValue[][] = [];
  for (const p of parts) {
    for (const f of p.compliant) {
      rows.push([
        p.entity,
        p.label,
        f.checkId ?? "",
        f.discipline,
        f.system,
        f.title,
        f.description,
        f.createdBy,
        f.createdAt ? new Date(f.createdAt) : null,
      ]);
    }
  }
  return {
    name: "Compliant notes",
    columns: [
      ...FRONT,
      { header: "Check", width: 15 },
      { header: "Discipline", width: 20 },
      { header: "Asset system", width: 26 },
      { header: "Title", width: 40, wrap: true },
      { header: "Note", width: 80, wrap: true },
      { header: "Written by", width: 22 },
      { header: "Written at", width: 16 },
    ],
    rows,
  };
}

/** The workbook. Sheet order: cover, the review sheet (the one to read first),
 *  the compliant notes, then every per-audit sheet stacked. */
export function allAuditsWorkbook(parts: AuditPart[]): Sheet[] {
  if (parts.length === 0) throw new Error("No audit on this device has any captured data yet.");

  const stacked: Sheet[] = [];
  for (const build of PER_AUDIT) {
    const per = parts.map((part) => ({ part, sheet: build(part.x) }));
    stacked.push(stack(per[0].sheet.name, per));
  }
  const register = stacked.find((s) => s.name === "Register")!;
  const review = reviewSheet(register);
  return [coverSheet(parts), review, compliantSheet(parts), ...stacked];
}

function coverSheet(parts: AuditPart[]): Sheet {
  const rows: CellValue[][] = parts.map((p) => {
    const rs = Object.values(p.x.responses);
    return [
      p.entity,
      p.label,
      p.x.checks.length,
      rs.filter((r) => r.captured).length,
      rs.filter((r) => r.compliance === "C").length,
      rs.filter((r) => r.compliance === "NC").length,
      p.x.findings.length,
      p.compliant.length,
    ];
  });
  return {
    name: "About this export",
    columns: [
      { header: "Entity", width: 8 },
      { header: "Audit", width: 16 },
      { header: "Check-points in scope", width: 20 },
      { header: "Captured", width: 11 },
      { header: "Desk: compliant", width: 15 },
      { header: "Desk: non-compliant", width: 18 },
      { header: "Findings", width: 10 },
      { header: "Compliant notes", width: 15 },
    ],
    rows: [
      ...rows,
      [],
      ["How to read this workbook"],
      ["A blank verdict means NOT CAPTURED, never compliant."],
      ["Start at Compliance & notes: every verdict (desk, field, evidence, site inspection, combined) and every note, one row per check-point per audit."],
      ["Compliant notes are the notes written on checks that are fine. They are not findings, so no other sheet has them."],
      ["Only the audits this device holds are included. An audit nobody has opened on this device is not here."],
      ["The airport-wide forms (interviews, PPE, site access, toolbox talks, incidents, attendance) are left out — export those per audit."],
    ],
  };
}

