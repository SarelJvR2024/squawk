"use client";

import { localiseRefsFor } from "./sites";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import {
  BUNDLE_KIND,
  BUNDLE_VERSION,
  mergeBundle,
  adoptUntaggedFindings,
  compactPullInClones,
  normalizeFinding,
  normalizeHazard,
  refuse,
  type Bundle,
  type MergeReport,
} from "./merge";
import { useMemo } from "react";
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import { clearAllMedia, delBlob, delBlobs } from "./media";
import type { CombinePlan, PullPlan } from "./triageCombine";

/** What it takes to take one combineByCheck step back. */
export type CombineUndo =
  | { kind: "merged"; keep: string; at: number }
  | { kind: "updated"; id: string; prev: Partial<Finding> }
  | { kind: "created"; id: string };
import type {
  LibraryPhoto,
  AdHocItem,
  ApologyEntry,
  Attachment,
  AttendanceRegister,
  AttendanceRow,
  Capture,
  Check,
  Compliance,
  Contact,
  FeedbackNote,
  Finding,
  MergeRecord,
  Hazard,
  AttendanceEntry,
  DiaryCategory,
  DiaryEntry,
  DiaryWorker,
  EvidenceItem,
  EvidenceMedium,
  IncidentReport,
  InterviewDay,
  InterviewEntry,
  Likelihood,
  PriorFinding,
  PriorRating,
  MitigationAction,
  PossibleEvent,
  PpeCheck,
  PpeEntry,
  RootCauseNote,
  ToolboxAttendee,
  ToolboxTalk,
  SystemAssessment,
  ProgressNote,
  Response,
  Role,
  SafetyFinding,
  Signature,
  SiteAccessLog,
  SiteAccessVisitor,
  SiteDay,
  Severity,
  SyncRun,
  PendingLabelFix,
  Verification,
  CheckChannelConfig,
  CheckChannels,
  HowToAskConfig,
  PhotoTargetsConfig,
} from "./types";
import { withChannels } from "./channels";
import { withHowToAsk } from "./howtoask";
import { withPhotoTarget } from "./phototargets";
import {
  type AuditDateOverride,
  auditWindow,
  CURRENT_ENTITY_CODE,
  CURRENT_VISIT_ID,
  ENTITIES,
  entity as entityOf,
  PROGRAMME_VISITS,
  type Visit as ProgrammeVisit,
} from "./programme";
import { needsDesk, needsField } from "./verification";
import { portalIdFor } from "./sites";
import { nextPhotoRef } from "./photos";
import { blobHeldElsewhere } from "./photoLibrary";
import { nextSignatureRef as nextInterviewSignatureRef, patchInvalidatesSignature as interviewPatchInvalidatesSignature } from "./interviews";
import {
  localDate,
  nextSignatureRef,
  patchInvalidatesSignature,
  closeoutSignedFieldsChanged,
} from "./attendance";
import { isfSignedFieldsChanged } from "./isf";
import { RETURNABLE, isHeldOriginal, isOutstanding } from "./evidence";
import {
  blankItems as blankPpeItems,
  nextSignatureRef as nextPpeSignatureRef,
  signedFieldsChanged as ppeSignedFieldsChanged,
} from "./ppe";
import {
  nextSignatureRef as nextSiteAccessSignatureRef,
  signedFieldsChanged as siteAccessSignedFieldsChanged,
} from "./siteAccess";
import {
  nextSignatureRef as nextToolboxSignatureRef,
  signedFieldsChanged as toolboxSignedFieldsChanged,
} from "./toolbox";
import { incidentSignedFieldsChanged } from "./incident";
import {
  nextSignatureRef as nextAttendanceRegisterSignatureRef,
  signedFieldsChanged as attendanceRegisterSignedFieldsChanged,
} from "./attendanceRegister";

/* The register and the 2025 data are pure lookups and live in ./register, so a
   non-React caller (src/lib/exports.ts) can use them without importing this
   client store. Re-exported here because every screen has always asked the
   store for them. */
export {
  CHECKS,
  PRIOR_RATINGS,
  PRIOR_FINDINGS,
  ALL_DISCIPLINES,
  checksAt,
  priorRatingsAt,
  priorFindingsAt,
  priorFor,
  disciplinesAt,
  checksOf,
  systemsOf,
  systemsAt,
  areasAt,
} from "./register";
import { CHECKS, checksAt, priorFindingsAt, priorRatingsAt } from "./register";

export const AUDITORS = [
  "Sarel Jansen van Rensburg",
  "Prince Mahlangu",
  "TPJV Electrical Lead",
  "TPJV Civil Lead",
  "TPJV Mechanical Lead",
];

/** Who a finding can be assigned to. The site-side roles carry the entity's own
 *  short code — an action at Cape Town cannot be owned by the "KSIA Electrical
 *  Engineer", which is what this list said when it was a flat constant. */
export function responsibleFor(entityCode: string): string[] {
  const short = entityOf(entityCode).short;
  return [
    `${short} Maintenance Engineering Manager`,
    `${short} Electrical Engineer`,
    `${short} Mechanical Engineer`,
    `${short} Civil Engineer`,
    `${short} B&FM Manager`,
    `${short} E&DM Coordinator`,
    `${short} Fire & Safety / SHE`,
    `${short} Airport Coordinator`,
    "Fuel Operator",
    "ACSA Corporate Office (Maintenance Engineering)",
  ];
}

/** Moved to riskVocab.ts (see its own header) so a pure module can read it
 *  without importing this whole file. Re-exported here, unchanged, so every
 *  existing `import { ROOT_CAUSES } from "@/lib/store"` keeps working. */
export { ROOT_CAUSES } from "./riskVocab";

/* ---------- scope ----------

   Everything an audit records belongs to one entity on one visit. Before this
   existed, `responses` was keyed by checkId alone and `verifications` by pf
   alone: capturing KSIA-ELE-001 at King Shaka and then switching to O.R. Tambo
   showed King Shaka's answer, and the September visit overwrote March's. The
   programme was modelled for ten entities across six visits while the data
   layer could hold exactly one cell of that grid.

   The scope key is the composite. Nothing outside this file builds one by
   hand. */

export const scopeKey = (entityCode: string, visitId: string) =>
  `${entityCode}/${visitId}`;

/* ---------- the programme is extensible ----------

   programme.json ships six visits, all of them at FALE. The other nine
   entities have none — so the entity picker could reach them and there was
   nowhere to put what you captured, and switching to O.R. Tambo left the visit
   id of King Shaka's cycle showing above an empty cycle strip.

   Visits are therefore state as well as data: the file seeds the programme,
   and audits created in the app are persisted alongside. A visit id is
   "YYYY-MM" and nothing may create one that is not, because carry-forward
   decides what an earlier visit is by sorting these strings. */

export const VISIT_ID = /^\d{4}-(0[1-9]|1[0-2])$/;

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** The programme's visits for one entity, plus any created in the app,
 *  oldest first. One ordering, used everywhere, so "the previous visit" means
 *  the same thing to carry-forward, the cycle strip and the Audits panel. */
export function mergeVisits(
  custom: ProgrammeVisit[],
  entityCode: string
): ProgrammeVisit[] {
  return [
    ...PROGRAMME_VISITS.filter((v) => v.entity === entityCode),
    ...custom.filter((v) => v.entity === entityCode),
  ].sort((a, b) => a.id.localeCompare(b.id));
}

export function visitLabelFor(visitId: string): string {
  const m = visitId.match(VISIT_ID);
  if (!m) return visitId;
  const [y, mm] = visitId.split("-");
  return `${MONTHS[Number(mm) - 1]} ${y}`;
}

/** A visit's own label/note, corrected — Sarel: "build an option where a
 *  user can edit the audit dates," then later, naming exactly why: "ORTIA
 *  audit of September was done early October, i need to change the date."
 *  A visit's id decides which month it's FILED under (carry-forward sorts
 *  by it, and changing it would mean a different visit), but the dates a
 *  reader actually sees — the masthead strip, the Audits panel — are just
 *  `label`/`note`, free text from programme.json. This is where
 *  `AuditDateOverride` (see its own doc comment in programme.ts) actually
 *  takes effect: applied once, here, rather than at every screen that
 *  prints a visit, so a correction typed once shows everywhere without
 *  each of them having to know overrides exist.
 *
 *  `auditFrom`/`auditTo` win over a stored `note` when both are set,
 *  through the SAME `auditWindow()` formatter every Entity-level window
 *  uses — "15 Sep – 18 Sep 2026" on one screen and "15–18 Sep 2026" on
 *  another is the exact drift that formatter already exists to prevent,
 *  and a correction is not exempt from it. */
export function withDateOverride(
  v: ProgrammeVisit,
  entityCode: string,
  overrides: Record<string, AuditDateOverride>
): ProgrammeVisit {
  const o = overrides[scopeKey(entityCode, v.id)];
  if (!o) return v;
  const note =
    o.auditFrom && o.auditTo ? auditWindow(o.auditFrom, o.auditTo, o.auditTbc) : (o.note ?? v.note);
  return { ...v, label: o.label ?? v.label, note };
}

export interface VisitData {
  responses: Record<string, Response>;
  verifications: Record<string, Verification>;
  captures: Capture[];
  /** Review notes on visual evidence, keyed by check. Optional rather than
   *  migrated in: an older persisted visit simply has none, which reads
   *  correctly as "nobody has commented yet". Bumping the version to add a
   *  field that is absent-means-empty would risk a migration for no gain. */
  feedback?: Record<string, FeedbackNote[]>;
  /** Things seen on the walk that the register does not cover. Optional for
   *  the same reason `feedback` is: an older persisted visit simply has none,
   *  which reads correctly as "nobody recorded any". Absent-means-empty is the
   *  one shape change that does not need a version bump, and inventing a
   *  migration to write `[]` into every historical visit would be a risk taken
   *  for no gain. */
  adhoc?: AdHocItem[];
  /** THE ASSET SYSTEM'S OWN RATING, keyed by `${discipline}|${system}`.
   *
   *  ACSA rates asset systems, not findings — see SystemAssessment. Per visit,
   *  because the whole point is comparing this audit's band to the last one's;
   *  a single rating carried across visits could not say a system improved.
   *
   *  Absent-means-empty, like `feedback` and `adhoc`: a visit persisted before
   *  this existed simply has none, which reads correctly as "nobody assessed
   *  any", so no persist version has to move. */
  systems?: Record<string, SystemAssessment>;
}

const EMPTY_VISIT: VisitData = Object.freeze({
  responses: Object.freeze({}) as Record<string, Response>,
  verifications: Object.freeze({}) as Record<string, Verification>,
  captures: Object.freeze([]) as unknown as Capture[],
  feedback: Object.freeze({}) as Record<string, FeedbackNote[]>,
  adhoc: Object.freeze([]) as unknown as AdHocItem[],
  systems: Object.freeze({}) as Record<string, SystemAssessment>,
});

function emptyResponse(checkId: string): Response {
  return {
    checkId,
    compliance: null,
    fieldCompliance: null,
    observation: "",
    evidencePicked: [],
    issuesPicked: [],
    walkaboutPicked: null,
    attachments: [],
    evidencePending: false,
    evidenceStatus: null,
    evidenceStatusNote: "",
    evidencePendingNote: "",
    evidenceProves: "",
    evidenceVerdict: null,
    siteInspection: null,
    combinedComment: "",
    combinedCommentAt: null,
    captured: false,
    capturedBy: "",
    capturedAt: null,
    deskDoneBy: "",
    deskDoneAt: null,
    fieldDoneBy: "",
    fieldDoneAt: null,
    flaggedForField: false,
  };
}

export type Portal = "desk" | "field";

const checkById = new Map(CHECKS.map((c) => [c.id, c]));

/** Has the desk half been answered? */
export const deskDone = (r: Response | undefined) => !!r?.deskDoneAt;

/** ANSWERED BUT NOT SAVED.
 *
 *  Every tap writes to the store as it happens — compliance, an evidence chip,
 *  a photograph, a typed observation — and Save is what stamps `deskDoneAt`.
 *  So a half-finished check is already distinguishable from an untouched one;
 *  nothing was showing it.
 *
 *  That gap is the one an auditor pays for. Walking a discipline, tapping
 *  answers as you go and saving at the end, the list looked identical for the
 *  check you had just answered and the check you had never opened — and an
 *  answer that is never saved is an answer that never happened. This is the
 *  count of what still needs verifying and saving. */
export const deskAnswered = (r: Response | undefined) =>
  !r?.deskDoneAt &&
  !!(
    r?.compliance ||
    r?.observation?.trim() ||
    r?.evidencePicked?.length ||
    r?.issuesPicked?.length ||
    r?.attachments?.length
  );

/** NEEDS A DESK COMMIT, EVEN IF ONE ALREADY HAPPENED (build prompt 2, 21 Nov
 *  2026 — "save is automatic"). `deskAnswered` alone is the wrong test for
 *  CheckDetail's passive auto-save (leaving a check by clicking a different
 *  one in the list, or navigating away, rather than pressing Next check):
 *  it is defined to read false forever once `deskDoneAt` is ever set, so a
 *  check committed on an earlier visit, then edited again and left
 *  passively, would never get its `deskDoneAt`/`deskDoneBy` re-stamped —
 *  the new answer is still safely in `responses` (patch() writes it
 *  regardless), but the "who/when last reviewed this" record would go
 *  stale and silently wrong. `patch()` stamps `updatedAt` on every write,
 *  `commit()` on none but itself — so a response touched since its own
 *  last commit reads `updatedAt` newer than `deskDoneAt`, which is exactly
 *  "edited and not yet re-saved", the already-committed case `deskAnswered`
 *  cannot see. */
export const needsDeskCommit = (r: Response | undefined) =>
  deskAnswered(r) || (!!r?.deskDoneAt && !!r?.updatedAt && r.updatedAt > r.deskDoneAt);

/** Has the field half been answered? */
export const fieldDone = (r: Response | undefined) => !!r?.fieldDoneAt;

/** A Capture's own fields, reshaped into what addAttachment/addAdhocAttachment
 *  take — the bytes stay where they are (`blobKey` is carried, not copied),
 *  only the record around them changes shape. One copy of this field list,
 *  used by both assignCapture and promoteCaptureToIssue, rather than two that
 *  drift the next time a field is added to Capture and only one call site
 *  remembers to carry it. */
function capturePayload(cap: Capture): Omit<Attachment, "id" | "createdAt"> {
  return {
    kind: cap.kind,
    name: cap.name,
    blobKey: cap.blobKey,
    mimeType: cap.mimeType,
    dataUrl: cap.dataUrl,
    /* Without this, an attachment assigned from the tray has no
       thumbDataUrl, so EvidenceThumb (ReviewRiskTable.tsx) falls through to
       fetching the full blob for its inline tile — exactly the per-row cost
       the thumb-first fix there exists to avoid, and tray-assigned photos
       are the common case. */
    thumbDataUrl: cap.thumbDataUrl,
    durationSec: cap.durationSec,
    transcript: cap.transcript,
    transcriptSource: cap.transcriptSource,
    unavailable: cap.unavailable,
    createdBy: cap.createdBy,
  };
}

/** Complete means both halves have been answered — not "somebody pressed
 *  Save once". Every one of the 324 checks now appears on both Capture and
 *  Field (see the note on needsDesk/needsField in src/lib/verification.ts),
 *  so every one of them needs both a document review and the asset seen;
 *  one half is half.
 *
 *  A CHECK WITH NO CHANNEL LEFT NEEDING IT IS COMPLETE WITH NO RESPONSE AT
 *  ALL. Checked first, before `!r`: Setup switching interview, evidence and
 *  walk all off for a check takes it out of both deskChecks (Capture) and
 *  the field list (Field) — see needsDesk/needsField — so there is no route
 *  left for anyone to ever open it and have `commit()` create a Response.
 *  Returning false for `r === undefined` unconditionally, as this used to,
 *  meant such a check could never read complete; nothing was wrong with the
 *  auditor, there was just nothing left for them to do. */
export function isComplete(
  checkId: string,
  r: Response | undefined,
  channels?: CheckChannelConfig
): boolean {
  const c = checkById.get(checkId);
  if (c && !needsDesk(c, channels) && !needsField(c, channels)) return true;
  if (!r) return false;
  if (!c) return !!r.deskDoneAt || !!r.fieldDoneAt;
  const deskOk = !needsDesk(c, channels) || !!r.deskDoneAt;
  const fieldOk = !needsField(c, channels) || !!r.fieldDoneAt;
  return deskOk && fieldOk;
}

/** What is still outstanding on a check, in words, for a screen to show. */
export function outstandingHalf(checkId: string, r: Response | undefined): Portal | null {
  const c = checkById.get(checkId);
  if (!c) return null;
  if (needsDesk(c) && !r?.deskDoneAt) return "desk";
  if (needsField(c) && !r?.fieldDoneAt) return "field";
  return null;
}

function emptyVerification(pf: string): Verification {
  return {
    pf,
    outcome: null,
    evidence: "",
    attachments: [],
    verifiedBy: "",
    verifiedAt: null,
  };
}

interface State {
  role: Role;
  auditor: string;
  /** Live speech-to-text while a voice note records. OFF until the auditor
   *  turns it on, because the browser's dictation engine is not on-device:
   *  Chrome streams the audio to Google's speech service to produce the text.
   *  Recording itself never depends on this — the audio is the evidence and
   *  is always kept locally. */
  dictation: boolean;
  /** The entity and visit every scoped read and write below belongs to. */
  entity: string;
  visit: string;
  /** THE SHARED DISCIPLINE FILTER — Capture, Review, Field and HIRA each
   *  used to keep this in their own local `useState`, so picking "Electrical"
   *  on Capture and then opening Field showed every discipline again. One
   *  value now, keyed by entity so moving to another airport does not carry
   *  one entity's pick onto another's register (same reasoning `setEntity`
   *  already uses for which visit to land on). "" means "no discipline
   *  picked" — Field and HIRA's own "All disciplines" state; Capture and
   *  Review have no such state (a desk or a walk is always IN one
   *  discipline), so they fall back to their first available discipline
   *  exactly as they did when this was local state, they just no longer
   *  need a place of their own to remember the choice. Dashboard's own
   *  discipline select deliberately does NOT read or write this — see the
   *  note on its call site for why. */
  disciplineFilterByEntity: Record<string, string>;
  byVisit: Record<string, VisitData>;
  /** Audits created in the app, on top of the six programme.json seeds. */
  customVisits: ProgrammeVisit[];
  /** Corrections to a visit's own dates/label/note — see AuditDateOverride's
   *  own doc comment in programme.ts. Keyed by scopeKey(entity, visitId). */
  auditDateOverrides: Record<string, AuditDateOverride>;
  /** Which of interview / evidence / walk each check needs, by check id.
   *  Exceptions only — see lib/channels.ts. Set in the Setup screen. */
  checkChannels: CheckChannelConfig;
  /** An optional "how to ask this" note per check, by check id. Written in
   *  Setup before the audit, shown on the Checks screen during the
   *  interview — see lib/howtoask.ts. */
  howToAsk: HowToAskConfig;
  /** An override on how many photographs a discipline's walk should aim for
   *  — by discipline, not by check. A discipline with no entry uses
   *  DEFAULT_PHOTO_TARGET (lib/phototargets.ts). Set in the Setup screen,
   *  read by the Walk screen's own counter. */
  photoTargets: PhotoTargetsConfig;
  /** Flat across the whole programme — a finding carries its own entity and
   *  originVisit, which is what lets a later visit see what an earlier one
   *  left open. */
  findings: Finding[];
  hazards: Hazard[];
  /** Every sync attempt to SharePoint, flat across the whole programme like
   *  findings and hazards — see SyncRun in types.ts for why. Scoped by entity
   *  on the way out (useEntitySyncRuns), not by visit: a sync written while
   *  looking at September is still the record a November visit needs to see
   *  when asking whether anything was ever actually sent. */
  syncRuns: SyncRun[];
  /** Photographs the portal has the bytes of but not the columns, carried
   *  across sessions — see PendingLabelFix in types.ts. Flat and never
   *  visit-reset for the same reason syncRuns is: a photo stuck this way
   *  from a September sync is still stuck in November until somebody
   *  retries the write that failed, and a dry run starting over must not
   *  make the app forget SharePoint is still missing it. */
  pendingLabelFixes: PendingLabelFix[];
  /** Immediate Safety Findings. Flat for the same reason findings are: an ISF
   *  raised at O.R. Tambo in September is still the thing a March visit has to
   *  ask about, and a per-visit slice would hide it. */
  safetyFindings: SafetyFinding[];
  /** Interview days — one register per site per calendar day, the same shape
   *  as site attendance and for the same reason. Flat, scoped by ENTITY on the
   *  way out: who has already been interviewed at this airport is what the
   *  next visit needs, not what this one captured. */
  interviewDays: InterviewDay[];
  /** Site days — TK-003 form 2's register and the daily diary. Flat, and
   *  scoped by entity on the way out: the question this answers is "who was on
   *  site at this airport that day", and the day may well belong to a visit
   *  nobody is looking at now. */
  siteDays: SiteDay[];
  /** The document and evidence collection log. Flat, scoped by entity on the
   *  way out: a document requested on the September visit and sent in November
   *  is the same debt, and a per-visit slice would open a second request for
   *  it. */
  evidenceItems: EvidenceItem[];
  /** PPE checks. Flat, scoped by entity on the way out, same reasoning as
   *  siteDays — but NOT one per calendar day: a morning gate check and an
   *  afternoon spot check in a different area are two separate occasions. */
  ppeChecks: PpeCheck[];
  /** Site access logs, one per area visited. Flat, scoped by entity, same
   *  shape as ppeChecks — "one per occasion", not "one per day". */
  siteAccessLogs: SiteAccessLog[];
  /** Toolbox talks, one per talk given — TK-003 form 6. Same "one per
   *  occasion" shape as ppeChecks and siteAccessLogs, for the same reason:
   *  two different briefings the same morning are two different records. */
  /** PHOTO LIBRARY — photographs kept for later, tagged with a discipline and
   *  an asset system, turned into a finding only if the auditor decides to.
   *  See LibraryPhoto in types.ts. Flat across the programme. */
  photoLibrary: LibraryPhoto[];
  addLibraryPhoto: (
    m: Omit<Attachment, "id" | "createdAt" | "createdBy" | "ref">,
    ctx?: { discipline?: string; system?: string; checkId?: string | null }
  ) => string;
  updateLibraryPhoto: (
    id: string,
    patch: {
      discipline?: string;
      system?: string;
      checkId?: string | null;
      caption?: string;
      location?: string;
      assetName?: string;
      assetRef?: string;
    }
  ) => void;
  /** Hides it. Nothing is hard-deleted and the file is kept. */
  removeLibraryPhoto: (id: string) => void;
  restoreLibraryPhoto: (id: string) => void;
  /** Attach library photos to a finding that already exists. The finding gets
   *  its own attachment (its own F-xxxxx_P0n reference) pointing at the same
   *  stored file; the library photo stays in the library. */
  attachLibraryPhotos: (findingId: string, photoIds: string[]) => number;
  toolboxTalks: ToolboxTalk[];
  /** Incident / near-miss reports — TK-003 form 5, built against Annexure 1
   *  of the OHS Act. Flat, scoped by entity, one per incident. */
  incidentReports: IncidentReport[];
  /** Attendance registers, one per register created — a signed sign-in
   *  sheet for a meeting, muster or briefing. Same "one per occasion" shape
   *  as toolboxTalks, and for the same reason: a morning muster and an
   *  afternoon one are two registers, not two rows in one. Replaces
   *  SiteDay.entries as of 3 October 2026 — see AttendanceRegister in
   *  types.ts. SiteDay itself is untouched and still carries the diary and
   *  the daily closeout. */
  attendanceRegisters: AttendanceRegister[];
  /** The people directory. Flat, and unlike everything above it not even
   *  scoped by visit at the record level — see the note on Contact in
   *  types.ts. A person's role at an airport does not change between audit
   *  cycles, so there is no "which visit" to carry. */
  contacts: Contact[];
  lastSavedAt: number | null;
  hydrated: boolean;
  /** Set when the last write to this device's own storage failed — see
   *  idbStorage.setItem below. Null means the last write that was attempted
   *  succeeded; it says nothing about writes still in flight. Deliberately
   *  NOT in `partialize`: it describes this device's storage right now, not
   *  the audit, and persisting it would have a device that recovers still
   *  showing yesterday's failure on its next launch. */
  persistError: string | null;
  clearPersistError: () => void;

  setRole: (r: Role) => void;
  setAuditor: (a: string) => void;
  setDictation: (on: boolean) => void;
  setEntity: (code: string) => void;
  /** Sets the shared discipline filter for the CURRENT entity only — see
   *  disciplineFilterByEntity above. */
  setDisciplineFilter: (discipline: string) => void;
  setVisit: (visitId: string) => void;
  /** Create an audit. Returns null on success, or why it was refused. */
  addVisit: (entityCode: string, visitId: string, note?: string) => string | null;
  /** Delete an audit created in the app. Refused if it holds anything, and
   *  never applicable to the programme.json seeds. */
  removeVisit: (entityCode: string, visitId: string) => string | null;
  /** Correct one visit's dates/label/note in place — see AuditDateOverride.
   *  Merges: an omitted field keeps whatever the override (or the programme
   *  file, if there is no override yet) already had. */
  setAuditDateOverride: (
    entityCode: string,
    visitId: string,
    p: Partial<Pick<AuditDateOverride, "auditFrom" | "auditTo" | "auditTbc" | "label" | "note">>
  ) => void;
  /** Revert a visit to exactly what the programme file says. */
  clearAuditDateOverride: (entityCode: string, visitId: string) => void;
  /** An audit's label/dates/note arriving from the shared record. Keeps the
   *  sender's updatedAt/updatedBy (so it is not re-stamped as this device's
   *  edit and bounced back) and loses to a newer local edit. */
  applyAuditMeta: (entityCode: string, visitId: string, meta: AuditDateOverride) => boolean;
  /** Turn interview / evidence / walk on or off for a set of checks. */
  setCheckChannels: (checkIds: string[], patch: Partial<CheckChannels>) => void;
  /** Sets the same note on every given check id — one id for a single
   *  check's own editor, several for "Apply to similar checks" in Setup. */
  setHowToAsk: (checkIds: string[], note: string) => void;
  /** Appends a transcribed voice note to one check's "how to ask" note,
   *  reading the latest value at write time — see its own implementation
   *  comment for why that matters. */
  appendHowToAsk: (checkId: string, text: string) => void;
  /** Sets (or, given a non-positive number, clears back to the default) one
   *  discipline's own photo target. */
  setPhotoTarget: (discipline: string, target: number) => void;
  openAudit: (entityCode: string, visitId: string) => void;

  visitData: () => VisitData;
  response: (checkId: string) => Response;
  patch: (checkId: string, p: Partial<Response>) => void;
  /** `evidencePending` marks ACSA's "compliant, proof still to come". It is
   *  only honoured with c === "C"; every other answer clears it, so the flag
   *  can never be left stranded on a non-compliance. */
  setCompliance: (checkId: string, c: Compliance | null, evidencePending?: boolean) => void;
  /** The Inspection screen's own verdict (`Response.fieldCompliance`) — see
   *  that field's own doc comment in types.ts. A separate entry point from
   *  `setCompliance` on purpose: `evidencePending` is a Checks-screen RFI
   *  concept with no equivalent question here, so there is nothing of
   *  `setCompliance`'s for this to share. */
  setFieldCompliance: (checkId: string, c: Compliance | null) => void;
  toggleEvidence: (checkId: string, i: number) => void;
  toggleIssue: (
    checkId: string,
    i: number,
    f: Omit<Finding, "id" | "createdAt" | "entity">
  ) => void;
  setWalkabout: (checkId: string, i: number | null, sets?: Compliance) => void;
  appendObservation: (checkId: string, text: string) => void;
  /** field/page.tsx's own counterpart to appendObservation — see
   *  Response.fieldObservation's doc comment in types.ts. */
  appendFieldObservation: (checkId: string, text: string) => void;
  commit: (checkId: string, portal: Portal) => void;

  addFinding: (f: Omit<Finding, "id" | "createdAt" | "entity">) => string;
  updateFinding: (id: string, p: Partial<Finding>) => void;
  /** Writes report reference numbers (src/lib/refNumbers.ts). Deliberately does
   *  NOT stamp updatedAt: a number handed out here must never win a merge
   *  against a colleague's newer edit. */
  applyRefNumbers: (plan: { findings: Record<string, number>; evidence: Record<string, number> }) => void;
  /** A finding's OWN evidence — see Finding.attachments' own doc comment for
   *  why this exists alongside addAttachment/addAdhocAttachment rather than
   *  reusing either: this is the one that works whether or not a check-point
   *  was ever picked. Same shape as addAdhocAttachment/addIsfAttachment,
   *  except this one RETURNS the new attachment's id (an empty string if the
   *  finding does not exist) — see the implementation's own doc comment. */
  addFindingAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => string;
  updateFindingAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeFindingAttachment: (id: string, attachmentId: string) => void;
  /** Appends a dated, attributed entry to a finding's remediation log. */
  addFindingProgress: (id: string, note: string) => void;
  /** By id, flat across the programme like the array itself — nothing a
   *  manual screen has needed before now (an issue-button finding withdraws
   *  through removeFindingsForIssue, and there has been no "delete this one
   *  finding" button anywhere), but "Import observation pack"'s undo needs
   *  to remove exactly the findings it created, and mutating `findings`
   *  from outside the store would bypass whatever else this file ever
   *  decides a removal should do — same reasoning as removeHazard. */
  removeFinding: (id: string) => void;
  /** Undo removeFinding — clears the deleted flag. */
  restoreFinding: (id: string) => void;
  /** Fold duplicate findings into one. The kept finding takes `patch` and every
   *  attachment of the absorbed ones; the absorbed ones are soft-deleted and
   *  emptied (so one blob has one owner). Recorded on the kept finding, so
   *  undoMerge can put everything back. */
  mergeFindings: (keepId: string, absorbedIds: string[], patch: Partial<Finding>) => boolean;
  /** TRIAGE — one row per audit check. Applies plans from lib/triageCombine
   *  and returns what is needed to undo each one. */
  combineByCheck: (plans: CombinePlan[]) => CombineUndo[];
  undoCombine: (undo: CombineUndo[]) => void;
  /** Create / extend one Compliant (internal) row per audit check from its
   *  internal and other notes. Returns how many audit-check rows were created or updated. */
  pullInNotes: (plans: PullPlan[]) => number;
  /** Undo the merge recorded at `at` on the kept finding. */
  undoMerge: (keepId: string, at: number) => boolean;

  /** Hazards, flat across the programme like findings, each carrying its own
   *  entity and originVisit. Same reason: a hazard raised in September is what
   *  the March visit reads to see what it inherited. */
  addHazard: (h: Omit<Hazard, "id" | "createdAt" | "entity">) => string;
  updateHazard: (id: string, p: Partial<Hazard>) => void;
  removeHazard: (id: string) => void;

  /** One row in the sync history — see SyncRun in types.ts. Never updated
   *  after it is written, so there is no updateSyncRun: a sync either
   *  happened a certain way or it did not, and the log says which. */
  recordSyncRun: (r: Omit<SyncRun, "id" | "at">) => string;

  /** Upserts the still-unlabelled photographs from a sync's own second pass
   *  (SyncPanel.tsx) into the standing list a later "Finish labelling" can
   *  retry. Keyed on driveId+itemId: a photo already recorded this way gets
   *  its reason and recordedAt refreshed, not a second row. */
  recordPendingLabelFixes: (entries: Omit<PendingLabelFix, "id" | "recordedAt">[]) => void;
  /** One fix, resolved — removed after a later retry actually writes the
   *  columns. Never "resolved" by anything else; a row here means SharePoint
   *  still does not have this photo's columns, full stop. */
  resolvePendingLabelFix: (id: string) => void;
  /** The same fix, resolved by a DIFFERENT success — a fresh sync's own
   *  passes succeeding on a photo an earlier run had given up on. */
  clearPendingLabelFix: (driveId: string, itemId: string) => void;

  /* ---- Immediate Safety Findings. See src/lib/isf.ts for the SWP-07 rules. ----
     Only the description is required. An ISF is raised standing in front of the
     thing that could hurt somebody, and a form that refuses to save without
     every field is a form that gets written up later from memory. */
  addSafetyFinding: (description: string, seed?: Partial<SafetyFinding>) => string;
  updateSafetyFinding: (id: string, p: Partial<SafetyFinding>) => void;
  removeSafetyFinding: (id: string) => void;
  signIsf: (id: string, s: Omit<Signature, "ref">) => void;
  addIsfAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  updateIsfAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeIsfAttachment: (id: string, attachmentId: string) => void;

  /* ---- Interview records. See src/lib/interviews.ts. ----
     One register per site per calendar day, exactly like site attendance —
     openInterviewDay opens or returns, never creates a second record for a
     date that already has one. Only a name is required to add somebody: the
     auditor is standing in front of them, not filling in a form at a desk. */
  openInterviewDay: (date?: string) => string;
  updateInterviewDay: (id: string, p: Partial<InterviewDay>) => void;
  removeInterviewDay: (id: string) => void;
  addInterviewEntry: (id: string, name: string, seed?: Partial<InterviewEntry>) => string;
  /** Clears the entry's signature if the patch touches anything it stands
     behind — see patchInvalidatesSignature in src/lib/interviews.ts. */
  updateInterviewEntry: (id: string, entryId: string, p: Partial<InterviewEntry>) => void;
  removeInterviewEntry: (id: string, entryId: string) => void;
  signInterviewEntry: (id: string, entryId: string, s: Omit<Signature, "ref">) => void;
  /** The closing approval. Refuses (silently, the screen gates the button too)
     unless dayCanClose() would say yes. */
  closeInterviewDay: (id: string, closedBy: string, s?: Omit<Signature, "ref">) => void;
  reopenInterviewDay: (id: string) => void;
  /** Somebody meant to be interviewed who was not available — see
     ApologyEntry and InterviewDay.apologies. Never a signed entry. */
  addInterviewApology: (
    id: string,
    name: string,
    seed?: Partial<ApologyEntry>
  ) => string;
  updateInterviewApology: (
    id: string,
    apologyId: string,
    p: Partial<ApologyEntry>
  ) => void;
  removeInterviewApology: (id: string, apologyId: string) => void;

  /* ---- Site attendance and the daily diary. See src/lib/attendance.ts. ----
     ONE RECORD PER SITE PER CALENDAR DAY. openSiteDay RETURNS THE EXISTING ONE
     rather than making a second: two records for one day is two half-registers,
     both of which look complete, and the one somebody exports is the wrong
     one. */
  openSiteDay: (date?: string) => string;
  updateSiteDay: (id: string, p: Partial<SiteDay>) => void;
  removeSiteDay: (id: string) => void;
  /** Adds a person to the day and returns their entry id. Only a name. */
  addAttendee: (id: string, name: string, seed?: Partial<AttendanceEntry>) => string;
  /** Patches a person's row. Clears the signature if the patch touches anything
   *  the signature stands behind — see SIGNED_FIELDS. */
  updateAttendee: (id: string, entryId: string, p: Partial<AttendanceEntry>) => void;
  removeAttendee: (id: string, entryId: string) => void;
  /** Records a signature against a person's row. The reference is assigned
   *  here, from the day, so it is never reused. */
  signAttendee: (
    id: string,
    entryId: string,
    s: Omit<Signature, "ref">
  ) => void;
  addDayAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  updateDayAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeDayAttachment: (id: string, attachmentId: string) => void;

  /** The day's diary — see src/lib/diary.ts. Adding, patching or removing
   *  an entry clears diarySignature: the attestation was of the diary as it
   *  stood, and it no longer stands. */
  addDiaryEntry: (id: string, category: DiaryCategory, seed?: Partial<DiaryEntry>) => string;
  updateDiaryEntry: (id: string, entryId: string, p: Partial<DiaryEntry>) => void;
  removeDiaryEntry: (id: string, entryId: string) => void;
  signDiary: (id: string, s: Omit<Signature, "ref">) => void;
  /** One entry's own evidence — see the note beside the implementation. */
  addDiaryEntryAttachment: (
    id: string,
    entryId: string,
    a: Omit<Attachment, "id" | "createdAt">
  ) => void;
  updateDiaryEntryAttachment: (
    id: string,
    entryId: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeDiaryEntryAttachment: (id: string, entryId: string, attachmentId: string) => void;
  /** Who from the TPJV team worked on site this day. See DiaryWorker. */
  addDiaryWorker: (id: string, name: string, seed?: Partial<DiaryWorker>) => string;
  removeDiaryWorker: (id: string, workerId: string) => void;

  /* ---- The document and evidence collection log. See src/lib/evidence.ts. ----
     Only a title is required. Somebody is handing over a folder and walking
     off, and a form that will not save without knowing the revision number is a
     form filled in that evening from a photograph of the cover. */
  addEvidenceItem: (title: string, seed?: Partial<EvidenceItem>) => string;
  updateEvidenceItem: (id: string, p: Partial<EvidenceItem>) => void;
  removeEvidenceItem: (id: string) => void;
  /** Records receipt, and clears any standing "cannot be produced" declaration
   *  — producing the document contradicts it. */
  receiveEvidence: (id: string, from: string, medium: EvidenceMedium) => void;
  /** EVIDENCE REVIEW — "Re-request" (3.4 of the brief): clears the
   *  insufficient declaration and stamps a fresh `requestedAt`, which is what
   *  reads the item back as `requested` (see trackingStage's own comment on
   *  why). Clears `receivedAt`/`analysisAt`/`analysisNote` too — a document
   *  that did not satisfy the request is not still "received" or "analysed"
   *  once a fresh one has been asked for — but deliberately leaves
   *  `attachments`, `notes`, `signature` and every other field alone: the
   *  brief's own rule is "keeps files and history." */
  reRequestEvidence: (id: string) => void;
  signEvidence: (id: string, s: Omit<Signature, "ref">) => void;
  addEvidenceAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  updateEvidenceAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeEvidenceAttachment: (id: string, attachmentId: string) => void;

  /* ---- PPE checks. See src/lib/ppe.ts. ----
     Every occasion is its own record — not one per day — because a PPE check
     is tied to a gate or a moment, not to the whole site day. */
  openPpeCheck: (seed?: Partial<PpeCheck>) => string;
  updatePpeCheck: (id: string, p: Partial<PpeCheck>) => void;
  removePpeCheck: (id: string) => void;
  addPpePerson: (id: string, name: string, seed?: Partial<PpeEntry>) => string;
  updatePpePerson: (id: string, personId: string, p: Partial<PpeEntry>) => void;
  removePpePerson: (id: string, personId: string) => void;
  signPpePerson: (id: string, personId: string, s: Omit<Signature, "ref">) => void;

  /* ---- Site access logs, one per area visited. See src/lib/siteAccess.ts. ---- */
  openSiteAccessLog: (seed?: Partial<SiteAccessLog>) => string;
  updateSiteAccessLog: (id: string, p: Partial<SiteAccessLog>) => void;
  removeSiteAccessLog: (id: string) => void;
  addSiteAccessVisitor: (
    id: string,
    name: string,
    seed?: Partial<SiteAccessVisitor>
  ) => string;
  updateSiteAccessVisitor: (
    id: string,
    visitorId: string,
    p: Partial<SiteAccessVisitor>
  ) => void;
  removeSiteAccessVisitor: (id: string, visitorId: string) => void;
  signSiteAccessVisitor: (
    id: string,
    visitorId: string,
    s: Omit<Signature, "ref">
  ) => void;

  /* ---- Toolbox talks, one per talk. See src/lib/toolbox.ts. ---- */
  openToolboxTalk: (seed?: Partial<ToolboxTalk>) => string;
  updateToolboxTalk: (id: string, p: Partial<ToolboxTalk>) => void;
  removeToolboxTalk: (id: string) => void;
  addToolboxAttendee: (
    id: string,
    name: string,
    seed?: Partial<ToolboxAttendee>
  ) => string;
  updateToolboxAttendee: (
    id: string,
    attendeeId: string,
    p: Partial<ToolboxAttendee>
  ) => void;
  removeToolboxAttendee: (id: string, attendeeId: string) => void;
  signToolboxAttendee: (
    id: string,
    attendeeId: string,
    s: Omit<Signature, "ref">
  ) => void;

  /* ---- Attendance registers, one per register created. See
     src/lib/attendanceRegister.ts. openAttendanceRegister ALWAYS creates a
     new one, like openToolboxTalk — unlike openSiteDay, there is no
     open-or-return, because several registers the same day are exactly
     what this is for. ---- */
  openAttendanceRegister: (seed?: Partial<AttendanceRegister>) => string;
  updateAttendanceRegister: (id: string, p: Partial<AttendanceRegister>) => void;
  removeAttendanceRegister: (id: string) => void;
  addAttendanceRow: (
    id: string,
    name: string,
    seed?: Partial<AttendanceRow>
  ) => string;
  updateAttendanceRow: (
    id: string,
    rowId: string,
    p: Partial<AttendanceRow>
  ) => void;
  removeAttendanceRow: (id: string, rowId: string) => void;
  signAttendanceRow: (
    id: string,
    rowId: string,
    s: Omit<Signature, "ref">
  ) => void;
  /** Invited, did not attend, said so ahead of time — see ApologyEntry.
   *  Never a row: nothing here is signed. */
  addApology: (
    id: string,
    name: string,
    seed?: Partial<ApologyEntry>
  ) => string;
  updateApology: (
    id: string,
    apologyId: string,
    p: Partial<ApologyEntry>
  ) => void;
  removeApology: (id: string, apologyId: string) => void;

  /* ---- Incident / near-miss reports, built against OHS Act Annexure 1.
     See src/lib/incident.ts. ---- */
  addIncidentReport: (seed?: Partial<IncidentReport>) => string;
  updateIncidentReport: (id: string, p: Partial<IncidentReport>) => void;
  removeIncidentReport: (id: string) => void;
  signIncidentCompleted: (id: string, s: Omit<Signature, "ref">) => void;
  signIncidentCompetentPerson: (id: string, s: Omit<Signature, "ref">) => void;
  addIncidentAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  updateIncidentAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeIncidentAttachment: (id: string, attachmentId: string) => void;

  /* ---- Daily site closeout, TK-003 form 8 — fields live on SiteDay itself
     (see the note there); these two just need the same fixed-ref,
     invalidate-on-change signature handling every other signed record gets. ---- */
  signCloseoutLead: (id: string, s: Omit<Signature, "ref">) => void;
  signCloseoutAcsa: (id: string, s: Omit<Signature, "ref">) => void;

  /* ---- The people directory. Only a name is required — see the note on
     Contact in types.ts for why this is the one register with no visit or
     originVisit at all. ---- */
  addContact: (seed: Omit<Contact, "id" | "createdAt" | "updatedAt">) => string;
  updateContact: (id: string, p: Partial<Contact>) => void;
  removeContact: (id: string) => void;

  removeFindingsForIssue: (checkId: string, issueIndex: number) => void;

  verification: (pf: string) => Verification;
  /** Appends a dated, attributed entry to a carried item's progress log. */
  addProgress: (pf: string, note: string) => void;
  /** Same mechanism as addProgress, parallel log — the ACSA discussion log.
   *  See Verification.discussionLog for why it is a separate log rather than
   *  folded into progress or into `nextStep`. */
  addDiscussionNote: (pf: string, note: string) => void;
  patchVerification: (pf: string, p: Partial<Verification>) => void;
  /** THE VERIFICATION TWIN of addIsfAttachment/addDayAttachment/etc. —
   *  Verification already declared `attachments: Attachment[]` but nothing
   *  wrote one; see src/lib/sync.ts's upload-queue comment, which this
   *  updates. Same shape as every other attachment-carrying record's own
   *  triple: the id is minted here, a photograph's reference is prefixed
   *  with the verification's own key (`pf`), and the three strip the same
   *  identifying fields a caller must never be allowed to rename. */
  addVerificationAttachment: (pf: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  updateVerificationAttachment: (
    pf: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeVerificationAttachment: (pf: string, attachmentId: string) => void;
  /** The hazardous events one carried finding could lead to, each with its own
   *  likelihood. Recorded per visit, so the timeline says which audit thought
   *  of which. See PossibleEvent. Returns the new id, or "" if the event was
   *  blank. */
  addPossibleEvent: (
    pf: string,
    event: string,
    likelihood?: Likelihood | null,
    note?: string
  ) => string;
  patchPossibleEvent: (pf: string, id: string, p: Partial<PossibleEvent>) => void;
  removePossibleEvent: (pf: string, id: string) => void;

  /* ---- the asset system's own rating. See SystemAssessment. ---- */
  /** The pair, in one place, so no caller invents its own separator. */
  systemKey: (discipline: string, system: string) => string;
  /** Never undefined: an asset system nobody has assessed reads as an empty
   *  assessment, which is the honest state, rather than forcing every caller to
   *  handle a null. Nothing is written to the store by reading. */
  systemAssessment: (discipline: string, system: string) => SystemAssessment;
  patchSystem: (discipline: string, system: string, p: Partial<SystemAssessment>) => void;
  /** The hazardous events this asset system could lead to — same PossibleEvent
   *  shape as addPossibleEvent above, scoped to the system instead of a
   *  carried finding. No likelihood parameter: a system event is never rated
   *  on its own — see PossibleEvent's own header. Returns the new id, or ""
   *  if the event was blank. */
  addSystemEvent: (discipline: string, system: string, event: string, note?: string) => string;
  patchSystemEvent: (
    discipline: string,
    system: string,
    id: string,
    p: Partial<PossibleEvent>
  ) => void;
  removeSystemEvent: (discipline: string, system: string, id: string) => void;
  /* ---- root causes and actions, scoped to ONE hazardous event — see
     PossibleEvent's own header for why they moved off the shared system-level
     pool. ---- */
  addSystemEventRootCause: (
    discipline: string,
    system: string,
    eventId: string,
    cause: string,
    note?: string
  ) => string;
  patchSystemEventRootCause: (
    discipline: string,
    system: string,
    eventId: string,
    id: string,
    p: Partial<RootCauseNote>
  ) => void;
  removeSystemEventRootCause: (
    discipline: string,
    system: string,
    eventId: string,
    id: string
  ) => void;
  addSystemEventAction: (
    discipline: string,
    system: string,
    eventId: string,
    action: string
  ) => string;
  patchSystemEventAction: (
    discipline: string,
    system: string,
    eventId: string,
    id: string,
    p: Partial<MitigationAction>
  ) => void;
  removeSystemEventAction: (
    discipline: string,
    system: string,
    eventId: string,
    id: string
  ) => void;
  /** MIGRATION LEFTOVERS ONLY — see SystemAssessment.unassignedRootCauses.
   *  Moves one old entry onto the hazard it actually belongs to; the entry
   *  itself is never edited by this, only relocated. */
  assignUnassignedRootCause: (
    discipline: string,
    system: string,
    causeId: string,
    eventId: string
  ) => void;
  assignUnassignedAction: (
    discipline: string,
    system: string,
    actionId: string,
    eventId: string
  ) => void;
  /** Discards a migration leftover nobody wants filed onto a hazard —
   *  a duplicate, or one that turned out not to apply. */
  removeUnassignedRootCause: (discipline: string, system: string, causeId: string) => void;
  removeUnassignedAction: (discipline: string, system: string, actionId: string) => void;

  addAttachment: (checkId: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  /** Write a transcript, its provenance or a revision back onto a note that is
   *  already attached. Transcription happens after the fact, so the record has
   *  to be reachable again once the text comes back. */
  updateAttachment: (
    checkId: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeAttachment: (checkId: string, attachmentId: string) => void;
  /** Re-link an attachment — most often a photograph — from the check it is
   *  currently filed under to a different one. See the implementation's own
   *  doc comment for why this is a move rather than a field patch. */
  moveAttachment: (fromCheckId: string, attachmentId: string, toCheckId: string) => void;

  feedbackFor: (checkId: string) => FeedbackNote[];
  addFeedback: (checkId: string, text: string) => void;
  /** Everything this device holds for the audit in view, ready to hand to
   *  another auditor. */
  exportBundle: () => Bundle;
  /** Merge another auditor's bundle into the audit in view. Returns the report
   *  on success, or the reason it was refused — never a silent no-op. */
  importBundle: (b: Bundle) => MergeReport | string;
  toggleFeedbackResolved: (checkId: string, id: string) => void;
  removeFeedback: (checkId: string, id: string) => void;

  /** Things seen on the walk. See AdHocItem — these are NOT part of the 324
   *  and no count may treat them as though they were. */
  adhoc: () => AdHocItem[];
  /** Raises a Finding from a non-compliant walk item, the one shape
   *  addAdhoc/updateAdhoc both build it from — see their own comment. Not
   *  meant to be called from a component; it exists on the store (rather
   *  than as a private function) only so addAdhoc and updateAdhoc can each
   *  reach it through `get()` without one calling the other. */
  raiseFindingFromAdhoc: (item: AdHocItem) => string;
  /** The same thing, for a non-compliant REGISTER check-point — see
   *  setCompliance's own comment for why it exists and when it is (and is
   *  not) called. Not meant to be called from a component directly, same
   *  reasoning as raiseFindingFromAdhoc above. */
  raiseFindingFromCheck: (checkId: string, type?: "non-compliance" | "observation") => string;
  addAdhoc: (a: Omit<AdHocItem, "id" | "createdAt">) => string;
  updateAdhoc: (id: string, p: Partial<AdHocItem>) => void;
  /** One-time catch-up for an internal item marked NC before the
   *  NC-auto-raises-a-finding guarantee existed — see the implementation's
   *  own comment. excludedDisciplines mirrors buildPlan's own parameter of
   *  the same name, so this backfill holds back exactly what the Sync
   *  panel's own warning already excludes from its count. Returns how many
   *  it fixed. */
  backfillInternalNcFindings: (excludedDisciplines?: string[]) => number;
  /** Ties several walk items to the same check-point in one action — see
   *  BulkLinkWalkItemsSheet's own comment for why this exists. Loops
   *  updateAdhoc rather than writing the scope directly, so a bulk link
   *  goes through the one place an outcome-driven auto-raise can also fire
   *  (updateAdhoc's own NC guarantee), the same way every other multi-item
   *  write in this file does. Returns how many it set `checkId` on. */
  bulkLinkAdhocToCheck: (ids: string[], checkId: string) => number;
  removeAdhoc: (id: string) => void;
  addAdhocAttachment: (id: string, a: Omit<Attachment, "id" | "createdAt">) => void;
  /** The adhoc twin of updateAttachment. It did not exist, and that is why an
   *  inspection's photograph never reached the record store: the uploader had
   *  no way to write `cloudUrl` back onto one, so it did not walk them at all
   *  and the full-resolution image lived on exactly one tablet. */
  updateAdhocAttachment: (
    id: string,
    attachmentId: string,
    patch: Partial<Attachment>
  ) => void;
  removeAdhocAttachment: (id: string, attachmentId: string) => void;

  addCapture: (c: Omit<Capture, "id" | "createdAt">) => void;
  /** THE TRAY'S OWN "ATTACH TO ASSET SYSTEM" — build prompt 7. Sets `area`
   *  to a real asset-system name rather than creating a fourth kind of
   *  record: the Walk screen's own per-system photo count already counts
   *  whatever a capture's `area` says (AddSheet's precedent, build prompt
   *  5 — see that sheet's own comment on reusing this same field for
   *  exactly this). `id`/`blobKey`/`createdAt` are not patchable here, same
   *  convention updateAttachment/updateAdhocAttachment already enforce:
   *  this changes where a capture is filed, never what it is or which
   *  bytes it points at. */
  updateCapture: (captureId: string, patch: Partial<Omit<Capture, "id" | "blobKey" | "createdAt">>) => void;
  assignCapture: (captureId: string, checkId: string) => void;
  dropCapture: (captureId: string) => void;
  discardCapture: (captureId: string) => void;
  /** THE THIRD WAY TO GET AN UNASSIGNED CAPTURE OUT OF THE TRAY — build
   *  prompt 7 (Walk screen, 22 Nov 2026). The first two already existed:
   *  assign it to a check (assignCapture) or discard it (discardCapture).
   *  A photograph of something the register does not cover is neither — it
   *  wants to become its own record, the same AdHocItem/"WALK-xxxxx" walk
   *  item every other ad-hoc observation on this screen already is, not a
   *  fourth kind of thing. `description` is required here for the same
   *  reason it is required on AdHocItem itself (see that type's own header):
   *  a photograph with no account of what it shows is not a record of
   *  anything, so this cannot default it the way `area`/`discipline`/
   *  `system` safely can. Returns the new item's id. */
  promoteCaptureToIssue: (
    captureId: string,
    patch: { description: string; discipline?: string | null; system?: string | null },
  ) => string;

  /** Clears the CURRENT visit only. Wiping the whole programme because one
   *  visit needs restarting is not a thing anyone means to do. */
  resetVisit: () => void;
  /** Clears every visit at every entity, and every media file. For a dry run,
   *  where the point is to start from nothing twice in a morning. */
  resetEverything: () => void;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/** Every `blobKey` nested anywhere inside a record — attachments, a
 *  top-level signature, a signature on an entry/attendee buried inside an
 *  array, whatever shape this particular form happens to have. Walked
 *  generically rather than hand-enumerated per type: the Tier 1 forms (ISF,
 *  interviews, site days, PPE, site access, toolbox talks, incident
 *  reports, attendance registers) each nest their attachments and
 *  signatures differently, and a hand-written path is exactly the kind of
 *  thing that goes stale the next time a field moves. */
function collectBlobKeys(value: unknown, acc: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const v of value) collectBlobKeys(v, acc);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "blobKey" && typeof v === "string") acc.push(v);
      else collectBlobKeys(v, acc);
    }
  }
  return acc;
}

/** Capture.tsx already has this sentence for a photograph that could not be
 *  stored; the whole audit's own state never got the same one. zustand's
 *  persist middleware calls `setItem` after every `set()` and does not await
 *  it — a write that throws here becomes an unhandled promise rejection with
 *  nothing on screen, the exact failure mode Capture.tsx's own header
 *  describes finding and fixing for photo blobs, left open for everything
 *  else. */
function whyPersistFailed(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "QuotaExceededError" || /quota/i.test(String(err))) {
    return "No room left on this device to save your last change — it may not survive a reload. Open Export, download what you have, then clear some space.";
  }
  return `This device could not save your last change — it may not survive a reload. ${
    err instanceof Error && err.message ? err.message : "Try again, or reload now while this message is showing."
  }`;
}

/** The merge itself, on a plain list: pure, so Triage can apply a whole pass of
 *  merges in ONE store write (see combineByCheck). Null when there is nothing
 *  to merge. */
function mergeInto(
  list: Finding[],
  keepId: string,
  absorbedIds: string[],
  patch: Partial<Finding>,
  auditor: string,
  at: number,
): Finding[] | null {
  const keep = list.find((f) => f.id === keepId && !f.deletedAt);
  const gone = absorbedIds
    .filter((id) => id !== keepId)
    .map((id) => list.find((f) => f.id === id && !f.deletedAt))
    .filter((f): f is Finding => !!f);
  if (!keep || gone.length === 0) return null;
  const before: Partial<Finding> = {};
  for (const k of Object.keys(patch) as (keyof Finding)[]) {
    (before as Record<string, unknown>)[k] = keep[k];
  }
  /* A photograph keeps its bytes (blobKey) and gets a reference in the
     kept finding's own sequence, so exports never see two P01s. */
  let moved: Attachment[] = [...(keep.attachments ?? [])];
  const movedIds: string[] = [];
  const seen = new Set(moved.map((a) => a.blobKey).filter(Boolean));
  for (const g of gone) {
    for (const a of g.attachments ?? []) {
      if (a.blobKey && seen.has(a.blobKey)) continue; /* the same file twice */
      if (a.blobKey) seen.add(a.blobKey);
      moved = [...moved, { ...a, ...(a.kind === "photo" ? { ref: nextPhotoRef(keepId, moved) } : {}) }];
      movedIds.push(a.id);
    }
  }
  const record: MergeRecord = { at, by: auditor, absorbed: gone, survivorBefore: before, movedAttachmentIds: movedIds };
  const goneIds = new Set(gone.map((g) => g.id));
  return list.map((f) =>
    f.id === keepId
      ? { ...f, ...patch, attachments: moved, mergedFrom: [...(f.mergedFrom ?? []), record], updatedAt: at }
      : goneIds.has(f.id)
        ? { ...f, attachments: [], deletedAt: at, deletedBy: auditor, mergedInto: keepId, updatedAt: at }
        : f,
  );
}

const idbStorage = {
  getItem: async (name: string) => (await idbGet(name)) ?? null,
  setItem: (name: string, value: string): Promise<void> => {
    /* ONE WRITE IN FLIGHT, THE LATEST VALUE WAITING. Every store update asks
       for a write of the whole store; on a 7 MB store (O.R. Tambo) a burst of
       updates queued dozens of full copies in memory at once and the tab ran
       out of it. A newer value replaces any older one still waiting, because
       only the last state matters. */
    pendingWrite.set(name, value);
    const running = writing.get(name);
    if (running) return running;
    const run = (async () => {
      try {
        while (pendingWrite.has(name)) {
          const next = pendingWrite.get(name) as string;
          pendingWrite.delete(name);
          await writeOne(name, next);
        }
      } finally {
        writing.delete(name);
      }
    })();
    writing.set(name, run);
    return run;
  },
  removeItem: async (name: string) => {
    await idbDel(name);
  },
};
const pendingWrite = new Map<string, string>();
const writing = new Map<string, Promise<void>>();
async function writeOne(name: string, value: string): Promise<void> {
    try {
      await idbSet(name, value);
      /* A later write succeeding does not mean an earlier one did — but it
         does mean THIS device's storage is working again right now, which is
         the question the banner answers. */
      if (useStore.getState().persistError) useStore.setState({ persistError: null });
    } catch (err) {
      /* Only when it CHANGES. The persist middleware writes again after every
         setState, including this one, so an unconditional set made a failing
         device (storage full, no IndexedDB) retry forever: a write loop that
         pegs the CPU and, in Node, "Maximum call stack size exceeded". */
      const why = whyPersistFailed(err);
      if (useStore.getState().persistError !== why) useStore.setState({ persistError: why });
      /* Not rethrown: nothing awaits this promise (that is the bug this
         exists to work around), so throwing here would only turn into the
         same unhandled rejection with none of the above having run first. */
    }
}

/** Titles and notes never carry another airport's check-id prefix (the register is
 *  numbered KSIA- internally): rewritten on every write, so a wrong-airport id cannot be saved. */
function ownAirportRefs(title: string | undefined, description: string | undefined, entity: string | undefined): { title?: string; description?: string } {
  if (!entity) return {};
  const out: { title?: string; description?: string } = {};
  if (title !== undefined) out.title = localiseRefsFor(title, entity);
  if (description !== undefined) out.description = localiseRefsFor(description, entity);
  return out;
}
const next0 = (f: Finding, p: Partial<Finding>) => ({ title: p.title ?? f.title, description: p.description ?? f.description });

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /* Every scoped write goes through here, so a new entity or visit starts
         from a blank sheet instead of inheriting the last one's answers. */
      const writeScope = (fn: (d: VisitData) => Partial<VisitData>) =>
        set((s) => {
          const key = scopeKey(s.entity, s.visit);
          const current = s.byVisit[key] ?? {
            responses: {},
            verifications: {},
            captures: [],
          };
          return {
            byVisit: { ...s.byVisit, [key]: { ...current, ...fn(current) } },
          };
        });

      return {
        role: "tpjv",
        auditor: AUDITORS[0],
        dictation: false,
        entity: CURRENT_ENTITY_CODE,
        visit: CURRENT_VISIT_ID,
        disciplineFilterByEntity: {},
        byVisit: {},
        customVisits: [],
        auditDateOverrides: {},
        checkChannels: {},
        howToAsk: {},
        photoTargets: {},
        findings: [],
        hazards: [],
        syncRuns: [],
        pendingLabelFixes: [],
        safetyFindings: [],
        interviewDays: [],
        siteDays: [],
        evidenceItems: [],
        ppeChecks: [],
        siteAccessLogs: [],
        toolboxTalks: [],
        photoLibrary: [],
        incidentReports: [],
        attendanceRegisters: [],
        contacts: [],
        lastSavedAt: null,
        hydrated: false,
        persistError: null,
        clearPersistError: () => set({ persistError: null }),

        setRole: (role) => set({ role }),
        setAuditor: (auditor) => set({ auditor }),
        setDictation: (dictation) => set({ dictation }),

        setEntity: (code) =>
          set((s) => {
            /* Moving to another airport lands on a visit that airport actually
               has, rather than carrying across a visit id belonging to the
               previous one. An entity with no audits yet keeps the id showing
               so the shell has something to render; the Audits panel is where
               the first one gets created. */
            const visits = mergeVisits(s.customVisits, code);
            const keep = visits.some((v) => v.id === s.visit);
            const fallback =
              visits.find((v) => v.state === "current") ?? visits[visits.length - 1];
            return { entity: code, visit: keep ? s.visit : (fallback?.id ?? s.visit) };
          }),

        setVisit: (visit) => set({ visit }),

        setDisciplineFilter: (discipline) =>
          set((s) => ({
            disciplineFilterByEntity: { ...s.disciplineFilterByEntity, [s.entity]: discipline },
          })),

        addVisit: (entityCode, visitId, note) => {
          if (!VISIT_ID.test(visitId))
            return "A visit id must be YYYY-MM — carry-forward orders visits by sorting it.";
          const existing = mergeVisits(get().customVisits, entityCode);
          if (existing.some((v) => v.id === visitId))
            return `${entityOf(entityCode).short} already has an audit for ${visitLabelFor(visitId)}.`;
          set((s) => ({
            customVisits: [
              ...s.customVisits,
              {
                id: visitId,
                label: visitLabelFor(visitId),
                entity: entityCode,
                state: "scheduled",
                note: note?.trim() || "added in Squawk",
              },
            ],
          }));
          return null;
        },

        removeVisit: (entityCode, visitId) => {
          const seeded = PROGRAMME_VISITS.some(
            (v) => v.entity === entityCode && v.id === visitId
          );
          if (seeded) return "That audit comes from the programme and cannot be removed.";
          const d = get().byVisit[scopeKey(entityCode, visitId)];
          const hasData =
            !!d &&
            (Object.keys(d.responses).length > 0 ||
              Object.keys(d.verifications).length > 0 ||
              d.captures.length > 0);
          const hasFindings = get().findings.some(
            (f) => f.entity === entityCode && f.originVisit === visitId && !f.deletedAt
          );
          if (hasData || hasFindings)
            return "That audit holds captured data. Reset it first if you mean to discard it.";
          set((s) => ({
            customVisits: s.customVisits.filter(
              (v) => !(v.entity === entityCode && v.id === visitId)
            ),
          }));
          return null;
        },

        setAuditDateOverride: (entityCode, visitId, p) => {
          const key = scopeKey(entityCode, visitId);
          set((s) => ({
            auditDateOverrides: {
              ...s.auditDateOverrides,
              [key]: {
                ...s.auditDateOverrides[key],
                ...p,
                updatedAt: Date.now(),
                updatedBy: get().auditor,
              },
            },
          }));
        },

        setCheckChannels: (checkIds, patch) => {
          set((s) => ({ checkChannels: withChannels(s.checkChannels, checkIds, patch) }));
        },

        setHowToAsk: (checkIds, note) => {
          set((s) => ({ howToAsk: withHowToAsk(s.howToAsk, checkIds, note) }));
        },

        /* Reads the current note INSIDE the updater, not from a prop or a
           closure taken when transcription started — a voice note can take
           a moment to come back, and whatever was typed by hand in that gap
           must not be lost under it (code review on this branch: the first
           version read `note` from a stale closure and silently discarded
           anything typed while transcribe() was in flight). */
        appendHowToAsk: (checkId, text) => {
          set((s) => {
            const cur = s.howToAsk[checkId] ?? "";
            const next = cur.trim() ? `${cur}\n${text}` : text;
            return { howToAsk: withHowToAsk(s.howToAsk, [checkId], next) };
          });
        },

        setPhotoTarget: (discipline, target) => {
          set((s) => ({ photoTargets: withPhotoTarget(s.photoTargets, discipline, target) }));
        },

        clearAuditDateOverride: (entityCode, visitId) => {
          const key = scopeKey(entityCode, visitId);
          set((s) => {
            const next = { ...s.auditDateOverrides };
            delete next[key];
            return { auditDateOverrides: next };
          });
        },

        applyAuditMeta: (entityCode, visitId, meta) => {
          if (!meta || typeof meta.updatedAt !== "number") return false;
          const key = scopeKey(entityCode, visitId);
          const have = get().auditDateOverrides[key];
          if (have && have.updatedAt >= meta.updatedAt) return false;
          set((s) => ({
            auditDateOverrides: {
              ...s.auditDateOverrides,
              [key]: {
                auditFrom: meta.auditFrom,
                auditTo: meta.auditTo,
                auditTbc: meta.auditTbc,
                label: meta.label,
                note: meta.note,
                updatedAt: meta.updatedAt,
                updatedBy: String(meta.updatedBy ?? ""),
              },
            },
          }));
          return true;
        },

        openAudit: (entityCode, visitId) => set({ entity: entityCode, visit: visitId }),

        visitData: () => get().byVisit[scopeKey(get().entity, get().visit)] ?? EMPTY_VISIT,

        response: (checkId) => get().visitData().responses[checkId] ?? emptyResponse(checkId),

        /* EVERY response mutation funnels through here, which is why the
           merge stamp lives here and nowhere else. setCompliance,
           toggleEvidence, toggleIssue, setWalkabout, appendObservation, the
           attachment calls and commit all end up in this one function, so a
           new one cannot forget to say when it wrote. */
        patch: (checkId, p) =>
          writeScope((d) => ({
            responses: {
              ...d.responses,
              [checkId]: {
                ...(d.responses[checkId] ?? emptyResponse(checkId)),
                ...p,
                updatedAt: Date.now(),
              },
            },
          })),

        /* ONE ENTRY POINT, so the two fields cannot drift apart. Both are
           written on every call — including from the walkabout chips, which
           pass no flag and therefore clear it — which is what keeps
           "evidence pending" a trustworthy filter for the RFI list rather
           than a stale marker left behind by a changed answer. Sets the
           CHECKS screen's own verdict only — see `setFieldCompliance`
           immediately below for the Inspection screen's separate one.

           NON-COMPLIANT BECOMES A FINDING, same rule the walk already
           follows (see addAdhoc/updateAdhoc below) — Sarel: "if it is
           non-compliant that audit check becomes a finding." The old
           issue-button picker that used to raise one (toggleIssue) is no
           longer reachable from the UI (its checkbox list was removed from
           CheckDetail), so marking a check Non-compliant through these
           three buttons was the one path left with nothing tracking it.

           GUARDED BY actionStatus, NOT BY VISIT. A finding's whole point is
           to persist across visits until it is actually closed — so the
           first version of this guard, scoped to `originVisit === visit`,
           found independent review 30 October 2026: a check still broken
           at the NEXT visit gets re-tapped Non-compliant (every Response
           starts fresh per visit, compliance included), the guard looks
           only at THIS visit's findings, never sees the one still open from
           before, and mints a second. That is not an edge case — a
           persisting non-compliance re-confirmed visit after visit is
           exactly what this feature exists to track, so the bug fired on
           the normal case, not a rare one. The same review caught a second
           path into it: FindingDetail.tsx's "link to a check" flow calls
           `updateFinding` to attach checkId to an orphan finding raised on
           an EARLIER visit, then calls this function — the old
           visit-scoped guard missed that finding too and raised a second
           one on the check the reviewer had just finished linking the
           first to. Scoping by `checkId` + `entity` + "not already Closed"
           instead fixes both at once: a still-open finding from any visit
           blocks a duplicate, and a CLOSED one does not — a check that
           regresses after being fixed is a new non-compliance and
           correctly gets a fresh finding of its own.

           Marking it back off NC does NOT withdraw a finding this raised:
           unlike toggleIssue's own removeFindingsForIssue, there is no
           `issueIndex` this mechanism owns exclusively, so withdrawing on a
           verdict change risks deleting one a desk reviewer has since
           written up by hand against the same check — this file has no way
           to tell the two apart once raised, and leaving a stale finding
           for a person to close is the safer of the two wrong answers. */
        setCompliance: (checkId, c, evidencePending = false) => {
          get().patch(checkId, {
            compliance: c,
            evidencePending: c === "C" ? evidencePending : false,
          });
          /* NON-COMPLIANT AND OBSERVATION BOTH GET LOGGED (Sarel, 10 Dec 2026:
             "not perfect but not a non-compliance, but we still want to log it
             or mention it, we call it an observation"). An open finding on the
             check already carries it; otherwise one is raised, typed to match. */
          if (c === "NC" || c === "OBS") {
            const entity = get().entity;
            const hasOpenFinding = get().findings.some(
              (f) => f.checkId === checkId && f.entity === entity && f.actionStatus !== "Closed" && !f.deletedAt && (c === "NC" || f.findingType !== "compliant")
            );
            if (!hasOpenFinding) get().raiseFindingFromCheck(checkId, c === "OBS" ? "observation" : undefined);
          }
        },

        /* No evidencePending flag to carry, unlike setCompliance above — see
           that field's own doc comment in types.ts for why the Inspection
           screen's verdict has nothing of the Checks screen's RFI concept to
           share. */
        setFieldCompliance: (checkId, c) => get().patch(checkId, { fieldCompliance: c }),

        toggleEvidence: (checkId, i) => {
          const r = get().response(checkId);
          const picked = r.evidencePicked.includes(i)
            ? r.evidencePicked.filter((x) => x !== i)
            : [...r.evidencePicked, i];
          get().patch(checkId, { evidencePicked: picked });
        },

        toggleIssue: (checkId, i, findingSeed) => {
          const r = get().response(checkId);
          if (r.issuesPicked.includes(i)) {
            get().patch(checkId, { issuesPicked: r.issuesPicked.filter((x) => x !== i) });
            get().removeFindingsForIssue(checkId, i);
          } else {
            get().patch(checkId, {
              issuesPicked: [...r.issuesPicked, i],
              compliance: "NC",
            });
            get().addFinding({ ...findingSeed, checkId });
          }
        },

        setWalkabout: (checkId, i, sets) => {
          const r = get().response(checkId);
          const next = r.walkaboutPicked === i ? null : i;
          get().patch(checkId, {
            walkaboutPicked: next,
            ...(next !== null && sets ? { compliance: sets } : {}),
          });
        },

        appendObservation: (checkId, text) => {
          const r = get().response(checkId);
          const obs = r.observation ? `${r.observation.replace(/\s*$/, "")} ${text}` : text;
          get().patch(checkId, { observation: obs });
        },

        /* THE INSPECTION SCREEN'S OWN APPEND — same shape as appendObservation
           above, writing `fieldObservation` instead. field/page.tsx's own
           voice-note "Use it, word for word" calls this, never
           appendObservation, so a note spoken on the walk joins the walk's
           own field, not the desk's interview write-up. See
           Response.fieldObservation's own doc comment in types.ts. */
        appendFieldObservation: (checkId, text) => {
          const r = get().response(checkId);
          const obs = r.fieldObservation
            ? `${r.fieldObservation.replace(/\s*$/, "")} ${text}`
            : text;
          get().patch(checkId, { fieldObservation: obs });
        },

        addAttachment: (checkId, a) => {
          const r = get().response(checkId);
          get().patch(checkId, {
            attachments: [
              ...r.attachments,
              {
                ...a,
                id: uid(),
                /* Assigned here rather than in the component, so a photograph
                   taken in field mode and one taken at the desk are numbered by
                   the same rule and cannot collide. */
                ...(a.kind === "photo"
                  ? { ref: nextPhotoRef(portalIdFor(get().entity, checkId), r.attachments) }
                  : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        updateAttachment: (checkId, attachmentId, patch) => {
          const r = get().response(checkId);
          /* id, blobKey and createdAt identify the note and point at its
             bytes. A caller passing them would be renaming the evidence, so
             they are stripped rather than trusted. */
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().patch(checkId, {
            attachments: r.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        removeAttachment: (checkId, attachmentId) => {
          const r = get().response(checkId);
          const a = r.attachments.find((x) => x.id === attachmentId);
          if (a?.blobKey) void delBlob(a.blobKey);
          get().patch(checkId, {
            attachments: r.attachments.filter((x) => x.id !== attachmentId),
            /* See Response.removedAttachmentIds — recorded in the SAME patch
               call as the removal so a sync from a device that only saw the
               attachment (never the removal) cannot put it back. */
            removedAttachmentIds: [
              ...(r.removedAttachmentIds ?? []),
              { id: attachmentId, at: Date.now() },
            ],
          });
        },

        /* Sarel, 20 Oct 2026, on the Review screen: "I see some photos might
           not be linked to the correct asset system or to the correct audit
           check... we must have a function there where we can change the
           asset type and/or audit question that it is linked to."
           An Attachment carries no checkId of its own (see its own doc
           comment in types.ts) — which check it belongs to is entirely
           which Response.attachments array it lives in. So moving one is
           remove-then-add, not a field patch: out of `from`'s array, into
           `to`'s, with a FRESH photo ref under the destination check (the
           same rule addAttachment already uses) so the reference a reader
           sees — on screen, in the workbook's Photographs sheet, on a
           finding's own evidence list — names the check this is actually
           evidence for, not the one it was filed under by mistake.
           Everything else about the attachment (caption, the blob itself,
           cloudUrl) travels unchanged; an already-uploaded blob keeps its
           old object path — renaming it would mean downloading and
           re-uploading bytes this function has no reason to touch, and the
           new ref is still right for every reader of it from here on. */
        moveAttachment: (fromCheckId, attachmentId, toCheckId) => {
          if (fromCheckId === toCheckId) return;
          const from = get().response(fromCheckId);
          const a = from.attachments.find((x) => x.id === attachmentId);
          if (!a) return;
          const to = get().response(toCheckId);
          const moved: Attachment =
            a.kind === "photo"
              ? { ...a, ref: nextPhotoRef(portalIdFor(get().entity, toCheckId), to.attachments) }
              : a;
          get().patch(fromCheckId, {
            attachments: from.attachments.filter((x) => x.id !== attachmentId),
            /* See Response.removedAttachmentIds. The removal half of a move
               is a removal from `from`'s point of view — a stale sync of
               `from` must not resurrect the attachment there once it has
               moved on. The add half below is additive and needs no
               tombstone of its own. */
            removedAttachmentIds: [
              ...(from.removedAttachmentIds ?? []),
              { id: attachmentId, at: Date.now() },
            ],
          });
          get().patch(toCheckId, {
            attachments: [...to.attachments, moved],
          });
        },

        commit: (checkId, portal) => {
          const r = get().response(checkId);
          const now = Date.now();
          const who = get().auditor;
          const half =
            portal === "desk"
              ? { deskDoneBy: who, deskDoneAt: now }
              : { fieldDoneBy: who, fieldDoneAt: now };
          const next = { ...r, ...half };
          /* `captured` is derived, never asserted. It goes true only once every
             mode the register declares for this check has been answered, so a
             desk save on a check that also needs the asset seen leaves it
             outstanding — which is the whole point of tracking the halves. */
          const complete = isComplete(checkId, next, get().checkChannels);
          /* compliance is NOT touched here. It used to default to "C" on every
             save — Sarel: "when i saved this one automatically was set to
             compliant... i also cant remove it from compliant" — because
             patch() merges onto the existing response, so even explicitly
             clearing the verdict and saving again hit this same default and
             snapped it straight back to Compliant. Saving a walkabout note is
             not a verdict; isComplete() above already tracks "both halves
             answered" from deskDoneAt/fieldDoneAt alone, so nothing here
             needs compliance to be non-null — leaving it exactly as the
             auditor set it, including null for "not yet decided", is both
             correct and sufficient. */
          get().patch(checkId, {
            ...half,
            captured: complete,
            ...(complete ? { capturedBy: who, capturedAt: now } : {}),
          });
          set({ lastSavedAt: now });
        },

        addFinding: (f) => {
          const id = `F-${uid().toUpperCase().slice(0, 5)}`;
          set((s) => ({
            findings: [
              ...s.findings,
              { ...f, ...ownAirportRefs(f.title, f.description, s.entity), entity: s.entity, id, createdAt: Date.now(), updatedAt: Date.now() },
            ],
          }));
          return id;
        },

        addFindingAttachment: (id, a) => {
          const f = get().findings.find((x) => x.id === id);
          if (!f) return "";
          /* `?? []` throughout this trio — attachments is required on
             Finding's own type, but a record built by hand (a fixture, an
             older import path, anything outside the real migrate() above)
             can still genuinely lack it at runtime, and "not iterable" is a
             worse failure than treating absent as empty, the same call this
             codebase already makes everywhere else an attachments array is
             read (`r?.attachments ?? []`, item.attachments ?? [], …). */
          const existing = f.attachments ?? [];
          const newId = uid();
          get().updateFinding(id, {
            attachments: [
              ...existing,
              {
                ...a,
                id: newId,
                /* F-7K2P9_P01 — the finding's own id is the prefix, same
                   convention as addAdhocAttachment/addIsfAttachment, so an
                   image in the export zip names the finding it belongs to. */
                ...(a.kind === "photo" ? { ref: nextPhotoRef(id, existing) } : {}),
                createdAt: Date.now(),
              },
            ],
          });
          /* Returned so a caller juggling several not-yet-saved attachments
             at once (raise/page.tsx: a voice note tagged to a particular
             pending photo via Attachment.photoId) can learn the REAL id this
             store just minted and rewrite its own temporary one to match —
             otherwise that link points at an id that only ever existed in
             the caller's local state and breaks the moment this finding is
             reloaded. */
          return newId;
        },

        updateFindingAttachment: (id, attachmentId, patch) => {
          const f = get().findings.find((x) => x.id === id);
          if (!f) return;
          /* Same stripping as updateAttachment/updateAdhocAttachment: id,
             blobKey and createdAt identify the photograph and point at its
             bytes, so a caller passing them would be renaming the evidence. */
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateFinding(id, {
            attachments: (f.attachments ?? []).map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        removeFindingAttachment: (id, attachmentId) => {
          const f = get().findings.find((x) => x.id === id);
          if (!f) return;
          const existing = f.attachments ?? [];
          const a = existing.find((x) => x.id === attachmentId);
          /* THE RECORD GOES FIRST (Sarel, 7 Dec 2026: "the delete photos doesn't
             work"). Freeing the file used to run before the removal, and a
             failure there (a device whose photo library was never initialised
             threw on `.some`) stopped the click doing anything at all. The
             clean-up is now after, and can never undo or block the removal. */
          get().updateFinding(id, {
            attachments: existing.filter((x) => x.id !== attachmentId),
          });
          try {
            /* A photograph that came from the photo library shares its file with
               the library; never free a file another record still points at. */
            if (a?.blobKey && !blobHeldElsewhere(a.blobKey, get().photoLibrary ?? [], get().findings, a.id)) void delBlob(a.blobKey).catch(() => undefined);
          } catch {
            /* the file stays on the device; the record is already gone */
          }
        },

        /* Append, never overwrite — see ProgressNote. */
        addFindingProgress: (id, note) => {
          const text = note.trim();
          if (!text) return;
          const who = get().auditor;
          const visit = get().visit;
          set((s) => ({
            findings: s.findings.map((f) =>
              f.id === id
                ? {
                    ...f,
                    progress: [
                      ...(f.progress ?? []),
                      { at: Date.now(), by: who, visit, outcome: null, note: text },
                    ],
                    updatedAt: Date.now(),
                  }
                : f
            ),
          }));
          set({ lastSavedAt: Date.now() });
        },

        applyRefNumbers: (plan) =>
          set((s) => ({
            findings: s.findings.map((f) => (plan.findings[f.id] ? { ...f, refNo: plan.findings[f.id] } : f)),
            evidenceItems: s.evidenceItems.map((e) => (plan.evidence[e.id] ? { ...e, refNo: plan.evidence[e.id] } : e)),
          })),

        updateFinding: (id, p) =>
          set((s) => ({
            findings: s.findings.map((f) => {
              if (f.id !== id) return f;
              const next = { ...f, ...p, ...(p.title !== undefined || p.description !== undefined ? ownAirportRefs(next0(f, p).title, next0(f, p).description, f.entity) : {}), updatedAt: Date.now() };
              /* Compliant is never an issue and never in a report: choosing it
                 makes the note internal; choosing anything else takes it out
                 of Compliant and puts it back in the reports. */
              if (p.findingType === "compliant") {
                next.internalOnly = true;
                /* An explicit choice of Compliant also counts as compliant: the
                   pill, the chips and the Compliance filter read `checkState`, which
                   still said "nc" from the audit check and kept the row red. */
                if (p.checkState === undefined) next.checkState = "discussed";
                next.typeLocked = true;
              }
              else if (p.findingType && f.findingType === "compliant" && p.internalOnly === undefined) next.internalOnly = false;
              return next;
            }),
            /* PRIORITY 2 (review redesign) — every other action that
               touches persisted state already stamps lastSavedAt; this one
               had not, which is why the Review screen's own saving/saved/
               failed indicator (useFieldSaveStatus below) had nothing to
               read. Still set in the SAME set() call as the write itself —
               optimistic, matching every other call site, not a second
               render pass once IndexedDB confirms. */
            lastSavedAt: Date.now(),
          })),

        /* Code review on the first UI to ever call this on a real, user-
         *  chosen finding (the Root cause tab's own Delete button) found
         *  two gaps this function had while its only caller was Import
         *  pack's undo of a just-created, unlinked finding:
         *    - its attachments' blobs were never freed, unlike the
         *      identical cleanup removeFindingAttachment already does for
         *      a single attachment — an IndexedDB leak that grows with
         *      every delete.
         *    - a Hazard can hold this finding's id in its own findingIds
         *      (hazards/page.tsx's "promote to hazard" flow, entirely
         *      separate from Import pack), with no removal-side cleanup —
         *      that hazard's own "second opinion" AI-assist throws once
         *      the id it looks up no longer resolves to anything. */
        removeFinding: (id) => {
          /* SOFT: flag, never remove — see Finding.deletedAt. Photos, voice
             notes and hazard links are all kept so a restore is complete. */
          set((s) => ({
            findings: s.findings.map((x) =>
              x.id === id ? { ...x, deletedAt: Date.now(), deletedBy: s.auditor } : x
            ),
          }));
        },

        mergeFindings: (keepId, absorbedIds, patch) => {
          const at = Date.now();
          const next = mergeInto(get().findings, keepId, absorbedIds, patch, get().auditor, at);
          if (!next) return false;
          set({ findings: next, lastSavedAt: at });
          return true;
        },

        /* ONE WRITE FOR THE WHOLE PASS (Sarel, 2 Dec 2026: "Aw, Snap! Error
           code 5" opening O.R. Tambo's Triage). Every new row and every update
           used to be its own set(), and every set() re-serialises the WHOLE
           store to storage: O.R. Tambo's is 7 MB and dozens of checks needed a row,
           so that many sets queued gigabytes of writes and the tab ran
           out of memory. Rows to create and plain updates are now collected
           and land in one set(), the same way pullInNotes already does. Merges
           are applied to the same local copy, so they cost no extra writes. */
        combineByCheck: (plans) => {
          const undo: CombineUndo[] = [];
          const created: Finding[] = [];
          const patches = new Map<string, Partial<Finding>>();
          const now = Date.now();
          /* The pass works on a local copy, merges included, and lands in a single
             store write at the end. */
          let work = get().findings;
          let mergedAny = false;
          for (const p of plans) {
            const patch: Partial<Finding> = { description: p.description, stages: p.stages, combinedNoteKeys: p.keys };
            if (p.keep) {
              if (p.absorb.length > 0) {
                const next = mergeInto(work, p.keep, p.absorb, patch, get().auditor, now);
                if (next) {
                  work = next;
                  mergedAny = true;
                  undo.push({ kind: "merged", keep: p.keep, at: now });
                }
              } else {
                const cur = work.find((f) => f.id === p.keep);
                if (!cur) continue;
                const prev: Partial<Finding> = { description: cur.description, stages: cur.stages, combinedNoteKeys: cur.combinedNoteKeys };
                patches.set(p.keep, patch);
                undo.push({ kind: "updated", id: p.keep, prev });
              }
            } else {
              const id = `F-${uid().toUpperCase().slice(0, 5)}`;
              created.push({
                checkId: p.checkId,
                discipline: p.discipline,
                system: p.system,
                area: "",
                title: p.title,
                description: p.description,
                issueIndex: null,
                severity: null,
                likelihood: null,
                ratingConfirmed: false,
                rootCause: "",
                actions: [],
                actionStatus: "Open",
                originVisit: get().visit,
                priorRating: null,
                suggestedEvent: "",
                progress: [],
                adHoc: true,
                createdBy: get().auditor,
                attachments: [],
                ...patch,
                entity: get().entity,
                id,
                createdAt: now,
                updatedAt: now,
              } as Finding);
              undo.push({ kind: "created", id });
            }
          }
          if (created.length > 0 || patches.size > 0 || mergedAny) {
            set({
              findings: [
                ...work.map((f) => (patches.has(f.id) ? { ...f, ...patches.get(f.id), updatedAt: now } : f)),
                ...created,
              ],
              ...(mergedAny ? { lastSavedAt: now } : {}),
            });
          }
          return undo;
        },

        /* ONE WRITE FOR THE WHOLE PASS. This used to call addFinding once per
           audit check — 319 separate store updates on a big site, and every
           update re-serialised the entire persisted store to storage and
           re-ran every subscriber. That is what made Triage slow to open and,
           on a tablet, crash. Now every new row and every update lands in a
           single set(). It also looks for an existing row for the check in
           the FRESH state, so two passes racing can never create a second row
           for the same check. */
        pullInNotes: (plans) => {
          if (plans.length === 0) return 0;
          const now = Date.now();
          const st = get();
          const existing = new Map<string, string>();
          for (const f of st.findings) {
            if (f.entity === st.entity && f.originVisit === st.visit && !f.deletedAt && f.findingType === "compliant" && f.checkId && !existing.has(f.checkId)) existing.set(f.checkId, f.id);
          }
          /* Checks that already have a live issue row on this visit. A plan that
             would make ANOTHER Non-compliance row for one of them is dropped, so
             two passes racing, or a stale render, can never stack copies. */
          const hasIssueRow = new Set<string>();
          for (const f of st.findings) {
            if (f.entity === st.entity && f.originVisit === st.visit && !f.deletedAt && f.findingType !== "compliant" && f.checkId) hasIssueRow.add(f.checkId);
          }
          const patches = new Map<string, Partial<Finding>>();
          const created: Finding[] = [];
          let made = 0;
          for (const p of plans) {
            const keepId = p.keep ?? existing.get(p.checkId) ?? null;
            if (!keepId && p.asNc && hasIssueRow.has(p.checkId)) continue;
            made++;
            if (keepId) {
              const locked = st.findings.find((x) => x.id === keepId)?.typeLocked === true;
              patches.set(keepId, {
                description: p.description,
                combinedNoteKeys: p.keys,
                /* A row the auditor set to Compliant keeps that choice. */
                ...(locked ? {} : { checkState: p.state }),
                ...(p.asNc && !locked ? { findingType: "non-compliance" as const, internalOnly: false, ncMigrated: true } : {}),
              });
            } else {
              created.push({
                checkId: p.checkId,
                discipline: p.discipline,
                system: p.system,
                area: "",
                title: p.title,
                description: p.description,
                issueIndex: null,
                severity: null,
                likelihood: null,
                ratingConfirmed: false,
                rootCause: "",
                actions: [],
                actionStatus: "Open",
                originVisit: st.visit,
                priorRating: null,
                suggestedEvent: "",
                progress: [],
                adHoc: true,
                createdBy: st.auditor,
                attachments: [],
                findingType: p.asNc ? "non-compliance" : "compliant",
                internalOnly: !p.asNc,
                ...(p.asNc ? { ncMigrated: true } : {}),
                combinedNoteKeys: p.keys,
                checkState: p.state,
                entity: st.entity,
                id: `F-${uid().toUpperCase().slice(0, 5)}`,
                createdAt: now,
                updatedAt: now,
              } as Finding);
              existing.set(p.checkId, created[created.length - 1].id);
              if (p.asNc) hasIssueRow.add(p.checkId);
            }
          }
          if (made === 0) return 0;
          set((s) => ({
            findings: [
              ...s.findings.map((f) => (patches.has(f.id) ? { ...f, ...patches.get(f.id), updatedAt: now } : f)),
              ...created,
            ],
          }));
          return made;
        },

        undoCombine: (undo) => {
          for (const u of undo.slice().reverse()) {
            if (u.kind === "merged") get().undoMerge(u.keep, u.at);
            else if (u.kind === "updated") get().updateFinding(u.id, u.prev);
            else get().removeFinding(u.id);
          }
        },

        undoMerge: (keepId, at) => {
          const keep = get().findings.find((f) => f.id === keepId);
          const rec = keep?.mergedFrom?.find((m) => m.at === at);
          if (!keep || !rec) return false;
          const back = new Map(rec.absorbed.map((f) => [f.id, f]));
          const movedOut = new Set(rec.movedAttachmentIds);
          set((s) => ({
            findings: s.findings.map((f) => {
              if (f.id === keepId) {
                return {
                  ...f,
                  ...rec.survivorBefore,
                  attachments: (f.attachments ?? []).filter((a) => !movedOut.has(a.id)),
                  mergedFrom: (f.mergedFrom ?? []).filter((m) => m.at !== at),
                  updatedAt: Date.now(),
                };
              }
              const orig = back.get(f.id);
              return orig ? { ...orig, updatedAt: Date.now() } : f;
            }),
            lastSavedAt: Date.now(),
          }));
          return true;
        },

        addLibraryPhoto: (m, ctx) => {
          const id = `LP-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          set((s) => ({
            photoLibrary: [
              ...s.photoLibrary,
              {
                id,
                entity: s.entity,
                originVisit: s.visit,
                discipline: ctx?.discipline ?? "",
                system: ctx?.system ?? "",
                ...(ctx?.checkId ? { checkId: ctx.checkId } : {}),
                attachment: { ...m, kind: "photo", id: uid(), createdAt: now, createdBy: s.auditor },
                createdAt: now,
                createdBy: s.auditor,
              },
            ],
            lastSavedAt: now,
          }));
          return id;
        },

        updateLibraryPhoto: (id, patch) =>
          set((s) => ({
            photoLibrary: s.photoLibrary.map((p) => {
              if (p.id !== id) return p;
              const { discipline, system, checkId, ...media } = patch;
              return {
                ...p,
                ...(discipline !== undefined ? { discipline } : {}),
                ...(system !== undefined ? { system } : {}),
                ...(checkId !== undefined ? { checkId } : {}),
                attachment: { ...p.attachment, ...media },
                updatedAt: Date.now(),
              };
            }),
            lastSavedAt: Date.now(),
          })),

        removeLibraryPhoto: (id) =>
          set((s) => ({
            photoLibrary: s.photoLibrary.map((p) =>
              p.id === id ? { ...p, deletedAt: Date.now(), deletedBy: s.auditor } : p
            ),
            lastSavedAt: Date.now(),
          })),

        restoreLibraryPhoto: (id) =>
          set((s) => ({
            photoLibrary: s.photoLibrary.map((p) => {
              if (p.id !== id) return p;
              const { deletedAt: _d, deletedBy: _b, ...rest } = p;
              void _d;
              void _b;
              return rest;
            }),
          })),

        attachLibraryPhotos: (findingId, photoIds) => {
          const st = get();
          const f = st.findings.find((x) => x.id === findingId && !x.deletedAt);
          if (!f) return 0;
          let n = 0;
          for (const pid of photoIds) {
            const p = st.photoLibrary.find((x) => x.id === pid && !x.deletedAt);
            if (!p) continue;
            /* One library photo is attached to a finding once. */
            const have = (get().findings.find((x) => x.id === findingId)?.attachments ?? []).some(
              (a) => a.fromLibraryId === pid
            );
            if (have) continue;
            const { id: _i, createdAt: _c, ref: _r, ...rest } = p.attachment;
            void _i;
            void _c;
            void _r;
            get().addFindingAttachment(findingId, { ...rest, fromLibraryId: pid, createdBy: st.auditor });
            n++;
          }
          return n;
        },

        restoreFinding: (id) =>
          set((s) => ({
            findings: s.findings.map((x) => {
              if (x.id !== id) return x;
              const { deletedAt: _d, deletedBy: _b, ...rest } = x;
              void _d;
              void _b;
              return rest;
            }),
          })),

        addHazard: (h) => {
          const id = `HZ-${uid().toUpperCase().slice(0, 5)}`;
          set((s) => ({
            hazards: [
              ...s.hazards,
              { ...h, entity: s.entity, id, createdAt: Date.now(), updatedAt: Date.now() },
            ],
          }));
          return id;
        },

        updateHazard: (id, p) =>
          set((s) => ({
            hazards: s.hazards.map((h) =>
              h.id === id ? { ...h, ...p, updatedAt: Date.now() } : h
            ),
          })),

        removeHazard: (id) =>
          set((s) => ({ hazards: s.hazards.filter((h) => h.id !== id) })),

        recordSyncRun: (r) => {
          const id = `SYNC-${uid().toUpperCase().slice(0, 5)}`;
          set((s) => ({ syncRuns: [...s.syncRuns, { ...r, id, at: Date.now() }] }));
          return id;
        },

        recordPendingLabelFixes: (entries) => {
          if (!entries.length) return;
          set((s) => {
            const rest = s.pendingLabelFixes.filter(
              (p) => !entries.some((e) => e.driveId === p.driveId && e.itemId === p.itemId)
            );
            const fresh = entries.map((e) => ({
              ...e,
              id: `LABEL-${uid().toUpperCase().slice(0, 5)}`,
              recordedAt: Date.now(),
            }));
            return { pendingLabelFixes: [...rest, ...fresh] };
          });
        },

        resolvePendingLabelFix: (id) =>
          set((s) => ({ pendingLabelFixes: s.pendingLabelFixes.filter((p) => p.id !== id) })),

        /** The same photo's columns wrote successfully some OTHER way — a
         *  fresh sync's own two passes, say — after an earlier run had
         *  already given up on it. Keyed the same way recordPendingLabelFixes
         *  upserts, so this is the one other place that needs to know the
         *  shape rather than the generated id. */
        clearPendingLabelFix: (driveId, itemId) =>
          set((s) => ({
            pendingLabelFixes: s.pendingLabelFixes.filter(
              (p) => !(p.driveId === driveId && p.itemId === itemId)
            ),
          })),

        addSafetyFinding: (description, seed) => {
          const id = `ISF-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            safetyFindings: [
              ...s.safetyFindings,
              {
                entity: s.entity,
                originVisit: s.visit,
                /* The moment the auditor stopped, not the moment the form was
                   finished. SWP-07's "at once" is measured from here. */
                raisedAt: now,
                raisedBy: s0.auditor || "",
                recordedBy: s0.auditor || "",
                description,
                location: "",
                locationDescription: "",
                discipline: null,
                assetSystems: [],
                riskToPersons: "",
                immediateAction: "",
                actualImpact: "",
                potentialImpact: "",
                urgency: null,
                severity: null,
                likelihood: null,
                ratingConfirmed: false,
                rootCause: "",
                actions: [],
                actionStatus: "Open",
                notifiedTo: "",
                notifiedMethod: null,
                notifiedAt: null,
                writtenTo: "",
                writtenIssuedAt: null,
                acsaManagerName: "",
                authorisedBy: "",
                authorisedSignature: null,
                attachments: [],
                findingId: null,
                closedAt: null,
                closedBy: "",
                closureNote: "",
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateSafetyFinding: (id, p) =>
          set((s) => ({
            safetyFindings: s.safetyFindings.map((f) =>
              /* id and entity are what the record IS. A caller passing them
                 would be renaming a safety record after the fact, which is
                 the one thing a reviewer must be able to rule out.
                 raisedAt is deliberately NOT in this list — Sarel's field
                 list asked for an editable date and time, same reasoning as
                 the PPE check: an ISF phoned in and backfilled from a paper
                 note at the end of the day needs its own real raise time,
                 not whatever the tablet said when someone got round to
                 typing it up. createdAt still cannot move, so the merge
                 cursor and the real capture order stay intact either way. */
              f.id === id
                ? {
                    ...f,
                    ...p,
                    id: f.id,
                    entity: f.entity,
                    createdAt: f.createdAt,
                    updatedAt: Date.now(),
                    /* The authorised signature attests to the substance of the
                       finding — see ISF_SIGNED_FIELDS. A patch that touches
                       none of those fields (notifiedTo, writtenTo, closure —
                       all of which move after signing as a matter of course)
                       leaves the mark standing. */
                    ...(isfSignedFieldsChanged(p) ? { authorisedSignature: null } : {}),
                  }
                : f
            ),
          })),

        removeSafetyFinding: (id) => {
          const f = get().safetyFindings.find((x) => x.id === id);
          const keys = [
            ...(f?.attachments ?? []).map((a) => a.blobKey),
            f?.authorisedSignature?.blobKey,
          ].filter((k): k is string => !!k);
          set((s) => ({ safetyFindings: s.safetyFindings.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        signIsf: (id, sig) => {
          const f = get().safetyFindings.find((x) => x.id === id);
          if (!f) return;
          const previous = f.authorisedSignature;
          get().updateSafetyFinding(id, { authorisedSignature: { ...sig, ref: `${id}_ISF` } });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        addIsfAttachment: (id, a) => {
          const f = get().safetyFindings.find((x) => x.id === id);
          if (!f) return;
          get().updateSafetyFinding(id, {
            attachments: [
              ...f.attachments,
              {
                ...a,
                id: uid(),
                /* ISF-7K2P9_P01. The record's own id is the prefix, so an image
                   in the export zip names the safety finding it belongs to. */
                ...(a.kind === "photo" ? { ref: nextPhotoRef(id, f.attachments) } : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        removeIsfAttachment: (id, attachmentId) => {
          const f = get().safetyFindings.find((x) => x.id === id);
          if (!f) return;
          const gone = f.attachments.find((a) => a.id === attachmentId);
          get().updateSafetyFinding(id, {
            attachments: f.attachments.filter((a) => a.id !== attachmentId),
          });
          /* The bytes go with it. Leaving them behind is how a tablet fills up
             with photographs nothing references. */
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        updateIsfAttachment: (id, attachmentId, patch) => {
          const f = get().safetyFindings.find((x) => x.id === id);
          if (!f) return;
          /* Same stripping as updateAttachment: these three identify the
             photograph and point at its bytes. */
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateSafetyFinding(id, {
            attachments: f.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        openInterviewDay: (date) => {
          const s0 = get();
          const day = date ?? localDate(Date.now());
          /* Open-or-return, exactly as openSiteDay is. Two registers for one
             day is the same silent failure here as it is for attendance. */
          const existing = s0.interviewDays.find(
            (d) => d.entity === s0.entity && d.date === day
          );
          if (existing) return existing.id;

          const id = `INT-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          set((s) => ({
            interviewDays: [
              ...s.interviewDays,
              {
                id,
                entity: s.entity,
                originVisit: s.visit,
                date: day,
                location: "",
                purpose: "",
                openedAt: now,
                openedBy: s0.auditor || "",
                entries: [],
                closedAt: null,
                closedBy: "",
                closeSignature: null,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateInterviewDay: (id, p) =>
          set((s) => ({
            interviewDays: s.interviewDays.map((d) =>
              /* id, entity and date are what the record IS — moving the date
                 would either collide with a real day or silently re-file
                 interviews onto a day nobody was there for. */
              d.id === id
                ? {
                    ...d,
                    ...p,
                    id: d.id,
                    entity: d.entity,
                    date: d.date,
                    openedAt: d.openedAt,
                    createdAt: d.createdAt,
                    updatedAt: Date.now(),
                  }
                : d
            ),
          })),

        removeInterviewDay: (id) => {
          const d = get().interviewDays.find((x) => x.id === id);
          const keys = [
            ...(d?.entries ?? []).map((e) => e.signature?.blobKey),
            d?.closeSignature?.blobKey,
          ].filter((k): k is string => !!k);
          set((s) => ({ interviewDays: s.interviewDays.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        addInterviewEntry: (id, name, seed) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return "";
          const entryId = uid();
          const now = Date.now();
          get().updateInterviewDay(id, {
            entries: [
              ...d.entries,
              {
                name,
                role: "",
                location: "",
                /* When the conversation began, not when the form was tidied
                   up — the only time on this row that cannot be reconstructed
                   afterwards. */
                startedAt: now,
                endedAt: null,
                signature: null,
                ...seed,
                id: entryId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return entryId;
        },

        updateInterviewEntry: (id, entryId, p) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          const invalidates = interviewPatchInvalidatesSignature(safe);
          get().updateInterviewDay(id, {
            entries: d.entries.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    ...safe,
                    ...(invalidates ? { signature: null } : {}),
                    updatedAt: Date.now(),
                  }
                : e
            ),
          });
        },

        removeInterviewEntry: (id, entryId) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return;
          const gone = d.entries.find((e) => e.id === entryId);
          get().updateInterviewDay(id, {
            entries: d.entries.filter((e) => e.id !== entryId),
          });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signInterviewEntry: (id, entryId, sig) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return;
          const ref = nextInterviewSignatureRef(id, d.entries);
          const previous = d.entries.find((e) => e.id === entryId)?.signature;
          set((s) => ({
            interviewDays: s.interviewDays.map((x) =>
              x.id === id
                ? {
                    ...x,
                    entries: x.entries.map((e) =>
                      e.id === entryId
                        ? { ...e, signature: { ...sig, ref }, updatedAt: Date.now() }
                        : e
                    ),
                    updatedAt: Date.now(),
                  }
                : x
            ),
          }));
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) {
            void delBlob(previous.blobKey);
          }
        },

        closeInterviewDay: (id, closedBy, sig) => {
          const d = get().interviewDays.find((x) => x.id === id);
          /* Guarded here too, not only by the screen disabling the button — a
             day cannot honestly be approved with somebody still mid-interview
             or nobody recorded at all. See dayCanClose in
             src/lib/interviews.ts. */
          if (!d || d.entries.length === 0 || d.entries.some((e) => !e.endedAt)) return;
          get().updateInterviewDay(id, {
            closedAt: Date.now(),
            closedBy,
            closeSignature: sig ? { ...sig, ref: `${id}_APPROVAL` } : null,
          });
        },

        reopenInterviewDay: (id) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (d?.closeSignature?.blobKey) void delBlob(d.closeSignature.blobKey);
          get().updateInterviewDay(id, {
            closedAt: null,
            closedBy: "",
            closeSignature: null,
          });
        },

        addInterviewApology: (id, name, seed) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return "";
          const apologyId = uid();
          const now = Date.now();
          get().updateInterviewDay(id, {
            apologies: [
              ...(d.apologies ?? []),
              {
                name,
                organisation: "",
                role: "",
                reason: "",
                ...seed,
                id: apologyId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return apologyId;
        },

        updateInterviewApology: (id, apologyId, p) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return;
          const { id: _i, createdAt: _c, ...safe } = p;
          void _i; void _c;
          get().updateInterviewDay(id, {
            apologies: (d.apologies ?? []).map((a) =>
              a.id === apologyId ? { ...a, ...safe, updatedAt: Date.now() } : a
            ),
          });
        },

        removeInterviewApology: (id, apologyId) => {
          const d = get().interviewDays.find((x) => x.id === id);
          if (!d) return;
          get().updateInterviewDay(id, {
            apologies: (d.apologies ?? []).filter((a) => a.id !== apologyId),
          });
        },

        openSiteDay: (date) => {
          const s0 = get();
          const day = date ?? localDate(Date.now());
          /* THE WHOLE POINT. A second record for a day that already has one is
             two half-registers: four names on the one somebody exports, three
             on the one still on the other tablet, and nothing on either saying
             the other exists. So this is open-or-return, and the screen has no
             way to ask for a duplicate. */
          const existing = s0.siteDays.find(
            (d) => d.entity === s0.entity && d.date === day
          );
          if (existing) return existing.id;

          const id = `ATT-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          set((s) => ({
            siteDays: [
              ...s.siteDays,
              {
                id,
                entity: s.entity,
                originVisit: s.visit,
                date: day,
                location: "",
                purpose: "",
                openedAt: now,
                openedBy: s0.auditor || "",
                dayStart: null,
                dayEnd: null,
                diaryEntries: [],
                diarySignature: null,
                workedBy: [],
                entries: [],
                attachments: [],
                closeoutFindingsToday: null,
                closeoutAllLoggedSheet9: null,
                closeoutNotes: "",
                closeoutLeadName: "",
                closeoutLeadSignature: null,
                closeoutAcsaName: "",
                closeoutAcsaSignature: null,
                closeoutClosedAt: null,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateSiteDay: (id, p) =>
          set((s) => ({
            siteDays: s.siteDays.map((d) =>
              /* id, entity and date are what the record IS, and `date` most of
                 all: moving a day's date would either collide with a real day
                 or silently re-file four people's attendance onto a day they
                 were not there. */
              d.id === id
                ? {
                    ...d,
                    ...p,
                    id: d.id,
                    entity: d.entity,
                    date: d.date,
                    openedAt: d.openedAt,
                    createdAt: d.createdAt,
                    /* The two closeout signatures stand behind the Y/N
                       reconciliation and its note; change any of those and
                       the mark is no longer of that statement. */
                    ...(closeoutSignedFieldsChanged(p)
                      ? { closeoutLeadSignature: null, closeoutAcsaSignature: null }
                      : {}),
                    updatedAt: Date.now(),
                  }
                : d
            ),
          })),

        removeSiteDay: (id) => {
          const d = get().siteDays.find((x) => x.id === id);
          /* The signatures go with it. They are bytes in the media store that
             nothing else references once the day is gone. */
          const keys = (d?.entries ?? [])
            .map((e) => e.signature?.blobKey)
            .filter((k): k is string => !!k);
          const shots = (d?.attachments ?? [])
            .map((a) => a.blobKey)
            .filter((k): k is string => !!k);
          set((s) => ({ siteDays: s.siteDays.filter((x) => x.id !== id) }));
          if (keys.length || shots.length) void delBlobs([...keys, ...shots]);
        },

        addAttendee: (id, name, seed) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return "";
          const entryId = uid();
          const now = Date.now();
          get().updateSiteDay(id, {
            entries: [
              ...d.entries,
              {
                name,
                organisation: "",
                role: "",
                /* Arrival is stamped on creation, because the form is completed
                   AT the gate as somebody walks in. A field that has to be
                   filled in by hand is a field that gets a round number typed
                   into it at five o'clock. */
                arrivedAt: now,
                departedAt: null,
                location: "",
                notes: "",
                inductionConfirmed: false,
                inductionRef: "",
                inductionExpires: null,
                signature: null,
                ...seed,
                id: entryId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return entryId;
        },

        updateAttendee: (id, entryId, p) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          /* THE SIGNATURE DOES NOT SURVIVE A CHANGE TO WHAT IT SIGNED FOR.
             The person put their mark on a statement — this is who I am, who I
             work for, what I do, and my induction is confirmed with this
             reference. Edit any of that and the mark is of something else. The
             times are deliberately outside the list; see SIGNED_FIELDS. */
          const invalidates = patchInvalidatesSignature(safe);
          get().updateSiteDay(id, {
            entries: d.entries.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    ...safe,
                    ...(invalidates ? { signature: null } : {}),
                    updatedAt: Date.now(),
                  }
                : e
            ),
          });
        },

        removeAttendee: (id, entryId) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const gone = d.entries.find((e) => e.id === entryId);
          get().updateSiteDay(id, {
            entries: d.entries.filter((e) => e.id !== entryId),
          });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signAttendee: (id, entryId, sig) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          /* The reference is assigned HERE rather than by the pad, because only
             the day knows which numbers it has already used. A person who signs,
             is corrected and signs again gets a new one: the first mark was of a
             different statement and the two must not be confusable. */
          const ref = nextSignatureRef(id, d.entries);
          const previous = d.entries.find((e) => e.id === entryId)?.signature;
          get().updateSiteDay(id, {
            entries: d.entries.map((e) =>
              e.id === entryId
                ? { ...e, signature: { ...sig, ref }, updatedAt: Date.now() }
                : e
            ),
          });
          /* A superseded mark's bytes go. The reference is not reused, so
             nothing can come to point at the wrong image; keeping the image of
             a statement nobody agreed to would be worse. */
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) {
            void delBlob(previous.blobKey);
          }
        },

        addDayAttachment: (id, a) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          get().updateSiteDay(id, {
            attachments: [
              ...d.attachments,
              {
                ...a,
                id: uid(),
                ...(a.kind === "photo"
                  ? { ref: nextPhotoRef(id, d.attachments) }
                  : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        removeDayAttachment: (id, attachmentId) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const gone = d.attachments.find((a) => a.id === attachmentId);
          get().updateSiteDay(id, {
            attachments: d.attachments.filter((a) => a.id !== attachmentId),
          });
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        updateDayAttachment: (id, attachmentId, patch) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateSiteDay(id, {
            attachments: d.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        addDiaryEntry: (id, category, seed) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return "";
          const entryId = uid();
          const now = Date.now();
          get().updateSiteDay(id, {
            diaryEntries: [
              ...d.diaryEntries,
              {
                category,
                at: now,
                text: "",
                attachments: [],
                ...seed,
                id: entryId,
                createdAt: now,
                updatedAt: now,
              },
            ],
            /* The signature was of the diary as it stood; adding a line
               changes what it stood for. */
            diarySignature: null,
          });
          return entryId;
        },

        updateDiaryEntry: (id, entryId, p) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const { id: _i, createdAt: _c, ...safe } = p;
          void _i; void _c;
          get().updateSiteDay(id, {
            diaryEntries: d.diaryEntries.map((e) =>
              e.id === entryId ? { ...e, ...safe, updatedAt: Date.now() } : e
            ),
            diarySignature: null,
          });
        },

        removeDiaryEntry: (id, entryId) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const gone = d.diaryEntries.find((e) => e.id === entryId);
          const keys = (gone?.attachments ?? []).map((a) => a.blobKey).filter((k): k is string => !!k);
          get().updateSiteDay(id, {
            diaryEntries: d.diaryEntries.filter((e) => e.id !== entryId),
            diarySignature: null,
          });
          if (keys.length) void delBlobs(keys);
        },

        signDiary: (id, sig) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const previous = d.diarySignature;
          get().updateSiteDay(id, { diarySignature: { ...sig, ref: `${id}_DIARY` } });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        /* ENTRY-LEVEL EVIDENCE, same shape as addDayAttachment/
           removeDayAttachment/updateDayAttachment just above but one level
           deeper — a photo or voice note belongs to the one line it is
           evidence for, not to the day as a whole. Deliberately does NOT
           clear diarySignature: the day's attestation is about the account
           given, and attaching evidence to it afterward does not change
           what was said, same reasoning as the day-level attachments. */
        addDiaryEntryAttachment: (id, entryId, a) => {
          const d = get().siteDays.find((x) => x.id === id);
          const entry = d?.diaryEntries.find((e) => e.id === entryId);
          if (!d || !entry) return;
          /* One photo-reference sequence for the whole day, day-level and
             per-entry attachments together — two photographs both numbered
             _P01 on the same record is the exact confusion a stable
             reference exists to prevent. */
          const allPhotos = [...d.attachments, ...d.diaryEntries.flatMap((e) => e.attachments)];
          get().updateSiteDay(id, {
            diaryEntries: d.diaryEntries.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    attachments: [
                      ...e.attachments,
                      {
                        ...a,
                        id: uid(),
                        ...(a.kind === "photo" ? { ref: nextPhotoRef(id, allPhotos) } : {}),
                        createdAt: Date.now(),
                      },
                    ],
                    updatedAt: Date.now(),
                  }
                : e
            ),
          });
        },

        removeDiaryEntryAttachment: (id, entryId, attachmentId) => {
          const d = get().siteDays.find((x) => x.id === id);
          const entry = d?.diaryEntries.find((e) => e.id === entryId);
          if (!d || !entry) return;
          const gone = entry.attachments.find((a) => a.id === attachmentId);
          get().updateSiteDay(id, {
            diaryEntries: d.diaryEntries.map((e) =>
              e.id === entryId
                ? { ...e, attachments: e.attachments.filter((a) => a.id !== attachmentId), updatedAt: Date.now() }
                : e
            ),
          });
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        updateDiaryEntryAttachment: (id, entryId, attachmentId, patch) => {
          const d = get().siteDays.find((x) => x.id === id);
          const entry = d?.diaryEntries.find((e) => e.id === entryId);
          if (!d || !entry) return;
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateSiteDay(id, {
            diaryEntries: d.diaryEntries.map((e) =>
              e.id === entryId
                ? {
                    ...e,
                    attachments: e.attachments.map((a) => (a.id === attachmentId ? { ...a, ...safe } : a)),
                    updatedAt: Date.now(),
                  }
                : e
            ),
          });
        },

        /* THE DAY'S WORKED-BY ROSTER. Lighter than Attendance on purpose —
           see DiaryWorker in types.ts — so adding/removing a name never
           touches diarySignature, the same reasoning as the day-level
           attachments: this says who did the work, not what the account of
           the day says. */
        addDiaryWorker: (id, name, seed) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return "";
          const workerId = uid();
          get().updateSiteDay(id, {
            workedBy: [...d.workedBy, { company: "TPJV", name, ...seed, id: workerId }],
          });
          return workerId;
        },

        removeDiaryWorker: (id, workerId) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          get().updateSiteDay(id, { workedBy: d.workedBy.filter((w) => w.id !== workerId) });
        },

        addEvidenceItem: (title, seed) => {
          const id = `DOC-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            evidenceItems: [
              ...s.evidenceItems,
              {
                entity: s.entity,
                originVisit: s.visit,
                title,
                documentNo: "",
                revision: "",
                documentDate: null,
                /* Asked for, as of now. An entry created on this screen is
                   almost always somebody writing down what they have just
                   requested; a document that simply appeared gets its
                   requestedAt cleared on the row. */
                requestedAt: now,
                requestedFrom: "",
                receivedAt: null,
                receivedFrom: "",
                receivedBy: s0.auditor || "",
                medium: null,
                isOriginal: false,
                returnedAt: null,
                returnedTo: "",
                unavailableAt: null,
                unavailableReason: "",
                analysisAt: null,
                analysisNote: "",
                insufficientAt: null,
                insufficientReason: "",
                checkIds: [],
                attachments: [],
                signature: null,
                notes: "",
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateEvidenceItem: (id, p) =>
          set((s) => ({
            evidenceItems: s.evidenceItems.map((e) =>
              /* id, entity and createdAt are what the record IS. The signature
                 is stripped too: it is set by signEvidence, which is where the
                 reference comes from. */
              e.id === id
                ? (() => {
                    const { signature: _s, ...safe } = p;
                    void _s;
                    return {
                      ...e,
                      ...safe,
                      id: e.id,
                      entity: e.entity,
                      createdAt: e.createdAt,
                      updatedAt: Date.now(),
                    };
                  })()
                : e
            ),
          })),

        removeEvidenceItem: (id) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          const keys = [
            ...(e?.attachments ?? []).map((a) => a.blobKey),
            e?.signature?.blobKey,
          ].filter((k): k is string => !!k);
          set((s) => ({ evidenceItems: s.evidenceItems.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        receiveEvidence: (id, from, medium) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          get().updateEvidenceItem(id, {
            receivedAt: Date.now(),
            receivedFrom: from,
            medium,
            /* PRODUCING IT CONTRADICTS HAVING SAID IT COULD NOT BE PRODUCED.
               Leaving the declaration standing would let the same document read
               as both received and unavailable, and the register would have to
               pick one — which is a decision no register should be making. */
            unavailableAt: null,
            unavailableReason: "",
            /* A photograph is not a document TPJV holds. Whatever the box says,
               nothing left ACSA's premises, so it cannot be an original out on
               loan and must not sit on the return list forever. */
            ...(RETURNABLE.includes(medium) ? {} : { isOriginal: false }),
          });
        },

        reRequestEvidence: (id) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          get().updateEvidenceItem(id, {
            requestedAt: Date.now(),
            insufficientAt: null,
            insufficientReason: "",
            receivedAt: null,
            analysisAt: null,
            analysisNote: "",
            /* Build prompt 6's code review: this used to leave
               unavailableAt/unavailableReason untouched, which never
               surfaced because the only existing caller reached this from
               stage "insufficient" — where unavailableAt is never set.
               Wiring "Re-request" up for an item already declared
               unavailable (the new unified screens' own quick action)
               exposed it: without clearing it here, displayStatus() would
               keep reading "unavailable" forever, the exact same way
               receiveEvidence already clears it on the opposite path
               ("receiving contradicts having declared it unproducible"). */
            unavailableAt: null,
            unavailableReason: "",
          });
        },

        signEvidence: (id, sig) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          const previous = e.signature;
          /* Numbered per item rather than across the log: an evidence entry
             carries one collector's mark, and `DOC-7K2P9_S01` reads better in a
             file than a log-wide counter nobody can place. */
          const n = Number(/_S(\d+)$/.exec(previous?.ref ?? "")?.[1] ?? 0) + 1;
          set((s) => ({
            evidenceItems: s.evidenceItems.map((x) =>
              x.id === id
                ? {
                    ...x,
                    signature: { ...sig, ref: `${id}_S${String(n).padStart(2, "0")}` },
                    updatedAt: Date.now(),
                  }
                : x
            ),
          }));
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) {
            void delBlob(previous.blobKey);
          }
        },

        addEvidenceAttachment: (id, a) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          get().updateEvidenceItem(id, {
            attachments: [
              ...e.attachments,
              {
                ...a,
                id: uid(),
                ...(a.kind === "photo"
                  ? { ref: nextPhotoRef(id, e.attachments) }
                  : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        removeEvidenceAttachment: (id, attachmentId) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          const gone = e.attachments.find((a) => a.id === attachmentId);
          get().updateEvidenceItem(id, {
            attachments: e.attachments.filter((a) => a.id !== attachmentId),
          });
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        updateEvidenceAttachment: (id, attachmentId, patch) => {
          const e = get().evidenceItems.find((x) => x.id === id);
          if (!e) return;
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateEvidenceItem(id, {
            attachments: e.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        openPpeCheck: (seed) => {
          const id = `PPE-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            ppeChecks: [
              ...s.ppeChecks,
              {
                entity: s.entity,
                originVisit: s.visit,
                date: localDate(now),
                location: "",
                purpose: "",
                noiseZone: false,
                openedAt: now,
                openedBy: s0.auditor || "",
                people: [],
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updatePpeCheck: (id, p) =>
          set((s) => ({
            ppeChecks: s.ppeChecks.map((c) =>
              c.id === id
                ? { ...c, ...p, id: c.id, entity: c.entity, createdAt: c.createdAt, updatedAt: Date.now() }
                : c
            ),
          })),

        removePpeCheck: (id) => {
          const c = get().ppeChecks.find((x) => x.id === id);
          const keys = (c?.people ?? [])
            .map((e) => e.signature?.blobKey)
            .filter((k): k is string => !!k);
          set((s) => ({ ppeChecks: s.ppeChecks.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        addPpePerson: (id, name, seed) => {
          const c = get().ppeChecks.find((x) => x.id === id);
          if (!c) return "";
          const personId = uid();
          const now = Date.now();
          get().updatePpeCheck(id, {
            people: [
              ...c.people,
              {
                name,
                organisation: "",
                role: "",
                items: blankPpeItems(),
                notes: "",
                signature: null,
                ...seed,
                id: personId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return personId;
        },

        updatePpePerson: (id, personId, p) => {
          const c = get().ppeChecks.find((x) => x.id === id);
          if (!c) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          const invalidates = ppeSignedFieldsChanged(safe);
          get().updatePpeCheck(id, {
            people: c.people.map((e) =>
              e.id === personId
                ? { ...e, ...safe, ...(invalidates ? { signature: null } : {}), updatedAt: Date.now() }
                : e
            ),
          });
        },

        removePpePerson: (id, personId) => {
          const c = get().ppeChecks.find((x) => x.id === id);
          if (!c) return;
          const gone = c.people.find((e) => e.id === personId);
          get().updatePpeCheck(id, { people: c.people.filter((e) => e.id !== personId) });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signPpePerson: (id, personId, sig) => {
          const c = get().ppeChecks.find((x) => x.id === id);
          if (!c) return;
          const ref = nextPpeSignatureRef(id, c.people);
          const previous = c.people.find((e) => e.id === personId)?.signature;
          get().updatePpeCheck(id, {
            people: c.people.map((e) =>
              e.id === personId ? { ...e, signature: { ...sig, ref }, updatedAt: Date.now() } : e
            ),
          });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        openSiteAccessLog: (seed) => {
          const id = `ACC-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            siteAccessLogs: [
              ...s.siteAccessLogs,
              {
                entity: s.entity,
                originVisit: s.visit,
                date: localDate(now),
                area: "",
                purpose: "",
                escortedBy: "",
                openedAt: now,
                openedBy: s0.auditor || "",
                endTime: null,
                notes: "",
                people: [],
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateSiteAccessLog: (id, p) =>
          set((s) => ({
            siteAccessLogs: s.siteAccessLogs.map((l) =>
              l.id === id
                ? { ...l, ...p, id: l.id, entity: l.entity, createdAt: l.createdAt, updatedAt: Date.now() }
                : l
            ),
          })),

        removeSiteAccessLog: (id) => {
          const l = get().siteAccessLogs.find((x) => x.id === id);
          const keys = (l?.people ?? [])
            .map((v) => v.signature?.blobKey)
            .filter((k): k is string => !!k);
          set((s) => ({ siteAccessLogs: s.siteAccessLogs.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        addSiteAccessVisitor: (id, name, seed) => {
          const l = get().siteAccessLogs.find((x) => x.id === id);
          if (!l) return "";
          const visitorId = uid();
          const now = Date.now();
          get().updateSiteAccessLog(id, {
            people: [
              ...l.people,
              {
                name,
                side: "TPJV",
                organisation: "",
                signature: null,
                ...seed,
                id: visitorId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return visitorId;
        },

        updateSiteAccessVisitor: (id, visitorId, p) => {
          const l = get().siteAccessLogs.find((x) => x.id === id);
          if (!l) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          const invalidates = siteAccessSignedFieldsChanged(safe);
          get().updateSiteAccessLog(id, {
            people: l.people.map((v) =>
              v.id === visitorId
                ? { ...v, ...safe, ...(invalidates ? { signature: null } : {}), updatedAt: Date.now() }
                : v
            ),
          });
        },

        removeSiteAccessVisitor: (id, visitorId) => {
          const l = get().siteAccessLogs.find((x) => x.id === id);
          if (!l) return;
          const gone = l.people.find((v) => v.id === visitorId);
          get().updateSiteAccessLog(id, { people: l.people.filter((v) => v.id !== visitorId) });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signSiteAccessVisitor: (id, visitorId, sig) => {
          const l = get().siteAccessLogs.find((x) => x.id === id);
          if (!l) return;
          const ref = nextSiteAccessSignatureRef(id, l.people);
          const previous = l.people.find((v) => v.id === visitorId)?.signature;
          get().updateSiteAccessLog(id, {
            people: l.people.map((v) =>
              v.id === visitorId ? { ...v, signature: { ...sig, ref }, updatedAt: Date.now() } : v
            ),
          });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        openToolboxTalk: (seed) => {
          const id = `TBX-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            toolboxTalks: [
              ...s.toolboxTalks,
              {
                entity: s.entity,
                originVisit: s.visit,
                date: localDate(now),
                topic: "",
                facilitator: "",
                location: "",
                openedAt: now,
                openedBy: s0.auditor || "",
                attendees: [],
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateToolboxTalk: (id, p) =>
          set((s) => ({
            toolboxTalks: s.toolboxTalks.map((t) =>
              t.id === id
                ? { ...t, ...p, id: t.id, entity: t.entity, createdAt: t.createdAt, updatedAt: Date.now() }
                : t
            ),
          })),

        removeToolboxTalk: (id) => {
          const t = get().toolboxTalks.find((x) => x.id === id);
          const keys = (t?.attendees ?? [])
            .map((a) => a.signature?.blobKey)
            .filter((k): k is string => !!k);
          set((s) => ({ toolboxTalks: s.toolboxTalks.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        addToolboxAttendee: (id, name, seed) => {
          const t = get().toolboxTalks.find((x) => x.id === id);
          if (!t) return "";
          const attendeeId = uid();
          const now = Date.now();
          get().updateToolboxTalk(id, {
            attendees: [
              ...t.attendees,
              {
                name,
                organisation: "",
                role: "",
                signature: null,
                ...seed,
                id: attendeeId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return attendeeId;
        },

        updateToolboxAttendee: (id, attendeeId, p) => {
          const t = get().toolboxTalks.find((x) => x.id === id);
          if (!t) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          const invalidates = toolboxSignedFieldsChanged(safe);
          get().updateToolboxTalk(id, {
            attendees: t.attendees.map((a) =>
              a.id === attendeeId
                ? { ...a, ...safe, ...(invalidates ? { signature: null } : {}), updatedAt: Date.now() }
                : a
            ),
          });
        },

        removeToolboxAttendee: (id, attendeeId) => {
          const t = get().toolboxTalks.find((x) => x.id === id);
          if (!t) return;
          const gone = t.attendees.find((a) => a.id === attendeeId);
          get().updateToolboxTalk(id, { attendees: t.attendees.filter((a) => a.id !== attendeeId) });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signToolboxAttendee: (id, attendeeId, sig) => {
          const t = get().toolboxTalks.find((x) => x.id === id);
          if (!t) return;
          const ref = nextToolboxSignatureRef(id, t.attendees);
          const previous = t.attendees.find((a) => a.id === attendeeId)?.signature;
          get().updateToolboxTalk(id, {
            attendees: t.attendees.map((a) =>
              a.id === attendeeId ? { ...a, signature: { ...sig, ref }, updatedAt: Date.now() } : a
            ),
          });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        /* ---- Attendance registers. See src/lib/attendanceRegister.ts. ---- */

        openAttendanceRegister: (seed) => {
          const id = `ATR-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            attendanceRegisters: [
              ...s.attendanceRegisters,
              {
                entity: s.entity,
                originVisit: s.visit,
                date: localDate(now),
                time: "",
                location: "",
                purpose: "",
                openedAt: now,
                openedBy: s0.auditor || "",
                rows: [],
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateAttendanceRegister: (id, p) =>
          set((s) => ({
            attendanceRegisters: s.attendanceRegisters.map((r) =>
              r.id === id
                ? { ...r, ...p, id: r.id, entity: r.entity, createdAt: r.createdAt, updatedAt: Date.now() }
                : r
            ),
          })),

        removeAttendanceRegister: (id) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          const keys = (r?.rows ?? [])
            .map((row) => row.signature?.blobKey)
            .filter((k): k is string => !!k);
          set((s) => ({
            attendanceRegisters: s.attendanceRegisters.filter((x) => x.id !== id),
          }));
          if (keys.length) void delBlobs(keys);
        },

        addAttendanceRow: (id, name, seed) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return "";
          const rowId = uid();
          const now = Date.now();
          get().updateAttendanceRegister(id, {
            rows: [
              ...r.rows,
              {
                name,
                organisation: "",
                role: "",
                phone: "",
                email: "",
                signature: null,
                ...seed,
                id: rowId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return rowId;
        },

        updateAttendanceRow: (id, rowId, p) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return;
          const { id: _i, createdAt: _c, signature: _s, ...safe } = p;
          void _i; void _c; void _s;
          const invalidates = attendanceRegisterSignedFieldsChanged(safe);
          get().updateAttendanceRegister(id, {
            rows: r.rows.map((row) =>
              row.id === rowId
                ? { ...row, ...safe, ...(invalidates ? { signature: null } : {}), updatedAt: Date.now() }
                : row
            ),
          });
        },

        removeAttendanceRow: (id, rowId) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return;
          const gone = r.rows.find((row) => row.id === rowId);
          get().updateAttendanceRegister(id, { rows: r.rows.filter((row) => row.id !== rowId) });
          if (gone?.signature?.blobKey) void delBlob(gone.signature.blobKey);
        },

        signAttendanceRow: (id, rowId, sig) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return;
          const ref = nextAttendanceRegisterSignatureRef(id, r.rows);
          const previous = r.rows.find((row) => row.id === rowId)?.signature;
          get().updateAttendanceRegister(id, {
            rows: r.rows.map((row) =>
              row.id === rowId ? { ...row, signature: { ...sig, ref }, updatedAt: Date.now() } : row
            ),
          });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        addApology: (id, name, seed) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return "";
          const apologyId = uid();
          const now = Date.now();
          get().updateAttendanceRegister(id, {
            apologies: [
              ...(r.apologies ?? []),
              {
                name,
                organisation: "",
                role: "",
                reason: "",
                ...seed,
                id: apologyId,
                createdAt: now,
                updatedAt: now,
              },
            ],
          });
          return apologyId;
        },

        updateApology: (id, apologyId, p) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return;
          const { id: _i, createdAt: _c, ...safe } = p;
          void _i; void _c;
          get().updateAttendanceRegister(id, {
            apologies: (r.apologies ?? []).map((a) =>
              a.id === apologyId ? { ...a, ...safe, updatedAt: Date.now() } : a
            ),
          });
        },

        removeApology: (id, apologyId) => {
          const r = get().attendanceRegisters.find((x) => x.id === id);
          if (!r) return;
          get().updateAttendanceRegister(id, {
            apologies: (r.apologies ?? []).filter((a) => a.id !== apologyId),
          });
        },

        addIncidentReport: (seed) => {
          const id = `INC-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          const s0 = get();
          set((s) => ({
            incidentReports: [
              ...s.incidentReports,
              {
                entity: s.entity,
                originVisit: s.visit,
                isNearMiss: false,
                date: localDate(now),
                time: "",
                location: "",
                affectedPersonName: "",
                affectedPersonIdNumber: "",
                bodyPartAffected: null,
                effect: null,
                exposure: "",
                reportedToCompensationCommissioner: false,
                reportedToDoL: false,
                doLReference: "",
                doLNotifiedAt: null,
                investigatorName: "",
                investigatorDesignation: "",
                investigationDate: "",
                description: "",
                suspectedCause: "",
                recommendedSteps: "",
                actions: [],
                actionStatus: "Open",
                hsCommitteeRemarks: "",
                completedBy: s0.auditor || "",
                completedSignature: null,
                competentPersonName: "",
                competentPersonSignature: null,
                attachments: [],
                ...seed,
                id,
                createdAt: now,
                updatedAt: now,
              },
            ],
          }));
          return id;
        },

        updateIncidentReport: (id, p) => {
          const { id: _i, createdAt: _c, completedSignature: _cs, competentPersonSignature: _ps, ...safe } = p;
          void _i; void _c; void _cs; void _ps;
          const invalidates = incidentSignedFieldsChanged(safe);
          set((s) => ({
            incidentReports: s.incidentReports.map((r) =>
              r.id === id
                ? {
                    ...r,
                    ...safe,
                    ...(invalidates
                      ? { completedSignature: null, competentPersonSignature: null }
                      : {}),
                    id: r.id,
                    entity: r.entity,
                    createdAt: r.createdAt,
                    updatedAt: Date.now(),
                  }
                : r
            ),
          }));
        },

        removeIncidentReport: (id) => {
          const r = get().incidentReports.find((x) => x.id === id);
          const keys = [r?.completedSignature?.blobKey, r?.competentPersonSignature?.blobKey].filter(
            (k): k is string => !!k
          );
          set((s) => ({ incidentReports: s.incidentReports.filter((x) => x.id !== id) }));
          if (keys.length) void delBlobs(keys);
        },

        signIncidentCompleted: (id, sig) => {
          const r = get().incidentReports.find((x) => x.id === id);
          if (!r) return;
          const previous = r.completedSignature;
          set((s) => ({
            incidentReports: s.incidentReports.map((x) =>
              x.id === id
                ? { ...x, completedSignature: { ...sig, ref: `${id}_COMPLETED` }, updatedAt: Date.now() }
                : x
            ),
          }));
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        signIncidentCompetentPerson: (id, sig) => {
          const r = get().incidentReports.find((x) => x.id === id);
          if (!r) return;
          const previous = r.competentPersonSignature;
          set((s) => ({
            incidentReports: s.incidentReports.map((x) =>
              x.id === id
                ? { ...x, competentPersonSignature: { ...sig, ref: `${id}_COMPETENT` }, updatedAt: Date.now() }
                : x
            ),
          }));
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        signCloseoutLead: (id, sig) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const previous = d.closeoutLeadSignature;
          get().updateSiteDay(id, {
            closeoutLeadSignature: { ...sig, ref: `${id}_CLOSEOUT_LEAD` },
            closeoutClosedAt: Date.now(),
          });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        signCloseoutAcsa: (id, sig) => {
          const d = get().siteDays.find((x) => x.id === id);
          if (!d) return;
          const previous = d.closeoutAcsaSignature;
          get().updateSiteDay(id, { closeoutAcsaSignature: { ...sig, ref: `${id}_CLOSEOUT_ACSA` } });
          if (previous?.blobKey && previous.blobKey !== sig.blobKey) void delBlob(previous.blobKey);
        },

        addIncidentAttachment: (id, a) => {
          const r = get().incidentReports.find((x) => x.id === id);
          if (!r) return;
          get().updateIncidentReport(id, {
            attachments: [
              ...r.attachments,
              {
                ...a,
                id: uid(),
                ...(a.kind === "photo" ? { ref: nextPhotoRef(id, r.attachments) } : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        updateIncidentAttachment: (id, attachmentId, patch) => {
          const r = get().incidentReports.find((x) => x.id === id);
          if (!r) return;
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateIncidentReport(id, {
            attachments: r.attachments.map((x) => (x.id === attachmentId ? { ...x, ...safe } : x)),
          });
        },

        removeIncidentAttachment: (id, attachmentId) => {
          const r = get().incidentReports.find((x) => x.id === id);
          if (!r) return;
          const gone = r.attachments.find((a) => a.id === attachmentId);
          get().updateIncidentReport(id, {
            attachments: r.attachments.filter((a) => a.id !== attachmentId),
          });
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        addContact: (seed) => {
          const id = `PPL-${uid().toUpperCase().slice(0, 5)}`;
          const now = Date.now();
          set((s) => ({
            contacts: [...s.contacts, { ...seed, id, createdAt: now, updatedAt: now }],
          }));
          return id;
        },

        updateContact: (id, p) =>
          set((s) => ({
            contacts: s.contacts.map((c) =>
              c.id === id ? { ...c, ...p, id: c.id, createdAt: c.createdAt, updatedAt: Date.now() } : c
            ),
          })),

        removeContact: (id) =>
          set((s) => ({ contacts: s.contacts.filter((c) => c.id !== id) })),

        removeFindingsForIssue: (checkId, issueIndex) =>
          set((s) => ({
            findings: s.findings.filter(
              (f) =>
                !(
                  f.checkId === checkId &&
                  f.issueIndex === issueIndex &&
                  f.entity === s.entity &&
                  f.originVisit === s.visit
                )
            ),
          })),

        verification: (pf) => get().visitData().verifications[pf] ?? emptyVerification(pf),

        patchVerification: (pf, p) => {
          const next = {
            ...get().verification(pf),
            ...p,
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        /* Append to the log rather than overwrite a cell. ACSA's own
           Progress/Update field is one cell that gets typed over, so by the
           time a finding closes nobody can say when it moved or who said so.
           Each entry carries its author, its time and the visit, and the
           outcome as it stood — a status that went from "Open - repeat" to
           "Closed" shows WHEN. The export flattens the log back into ACSA's
           single cell; their format, our history. */
        addProgress: (pf, note) => {
          const text = note.trim();
          if (!text) return;
          const cur = get().verification(pf);
          const entry: ProgressNote = {
            at: Date.now(),
            by: get().auditor,
            visit: get().visit,
            outcome: cur.outcome,
            note: text,
          };
          const next: Verification = {
            ...cur,
            progress: [...(cur.progress ?? []), entry],
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        /* THE ACSA DISCUSSION LOG — same append-only mechanism as addProgress
           just above, deliberately a separate log rather than folded into it.
           Sarel: a discussion note typed into "next step" "doesn't make sense
           there" — `nextStep` is a single current answer, this is a dated
           series nobody should have to overwrite to keep. */
        addDiscussionNote: (pf, note) => {
          const text = note.trim();
          if (!text) return;
          const cur = get().verification(pf);
          const entry: ProgressNote = {
            at: Date.now(),
            by: get().auditor,
            visit: get().visit,
            outcome: cur.outcome,
            note: text,
          };
          const next: Verification = {
            ...cur,
            discussionLog: [...(cur.discussionLog ?? []), entry],
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        /* THE VERIFICATION'S OWN ATTACHMENTS — same triple every other
           attachment-carrying record gets (see addIsfAttachment/
           addDayAttachment/addEvidenceAttachment and their own update/remove),
           written against `patchVerification` rather than a bespoke setter so
           it stamps `verifiedBy`/`updatedAt` the same way every other write to
           this record already does. */
        addVerificationAttachment: (pf, a) => {
          const v = get().verification(pf);
          get().patchVerification(pf, {
            attachments: [
              ...v.attachments,
              {
                ...a,
                id: uid(),
                /* The finding reference is the prefix, same as a walk item's
                   own id — a verification photograph reads F-7K2P9_P01 (or
                   the carried-forward key's own form) and names exactly which
                   follow-up it is evidence for. */
                ...(a.kind === "photo" ? { ref: nextPhotoRef(pf, v.attachments) } : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        updateVerificationAttachment: (pf, attachmentId, patch) => {
          const v = get().verification(pf);
          /* Same stripping as updateAttachment: these three identify the
             photograph and point at its bytes. */
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().patchVerification(pf, {
            attachments: v.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        removeVerificationAttachment: (pf, attachmentId) => {
          const v = get().verification(pf);
          const gone = v.attachments.find((a) => a.id === attachmentId);
          get().patchVerification(pf, {
            attachments: v.attachments.filter((a) => a.id !== attachmentId),
            /* See Response.removedAttachmentIds — same tombstone, for the
               Verification side. */
            removedAttachmentIds: [
              ...(v.removedAttachmentIds ?? []),
              { id: attachmentId, at: Date.now() },
            ],
          });
          /* The bytes go with it — the same rule every other
             removeXAttachment follows. */
          if (gone?.blobKey) void delBlob(gone.blobKey);
        },

        /* THE HAZARDOUS EVENTS ONE FINDING COULD LEAD TO — see PossibleEvent.
           Recorded against the VERIFICATION, so they belong to the visit that
           thought of them: an event nobody had considered in 2025 and that the
           2026 walk turned up is 2026's contribution, and flattening them onto
           the carried finding would lose which audit saw it. The next visit
           reads every earlier visit's list through the timeline. */
        addPossibleEvent: (pf, event, likelihood, note) => {
          const text = event.trim();
          if (!text) return "";
          const cur = get().verification(pf);
          const item: PossibleEvent = {
            id: `EV-${uid().toUpperCase().slice(0, 5)}`,
            event: text,
            /* UNRATED IS A REAL STATE and the default. The likelihood is the
               group's, agreed on the matrix; a walk-up guess filed as one is
               the drift ratingConfirmed exists to stop. */
            likelihood: likelihood ?? null,
            note: note?.trim() ?? "",
            createdAt: Date.now(),
            createdBy: get().auditor,
          };
          const next: Verification = {
            ...cur,
            possibleEvents: [...(cur.possibleEvents ?? []), item],
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
          return item.id;
        },

        patchPossibleEvent: (pf, id, p) => {
          const cur = get().verification(pf);
          const next: Verification = {
            ...cur,
            possibleEvents: (cur.possibleEvents ?? []).map((e) =>
              e.id === id ? { ...e, ...p } : e
            ),
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        removePossibleEvent: (pf, id) => {
          const cur = get().verification(pf);
          const next: Verification = {
            ...cur,
            possibleEvents: (cur.possibleEvents ?? []).filter((e) => e.id !== id),
            verifiedBy: get().auditor,
            updatedAt: Date.now(),
          };
          writeScope((d) => ({ verifications: { ...d.verifications, [pf]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        /* ------------------------------- the asset system's own rating --- */

        systemKey: (discipline, system) => `${discipline}|${system}`,

        systemAssessment: (discipline, system) => {
          const key = `${discipline}|${system}`;
          return (
            get().visitData().systems?.[key] ?? {
              key,
              discipline,
              system,
              /* UNRATED, and unrated is a real state. A band nobody agreed must
                 never render as Green — see ratingConfirmed. */
              severity: null,
              likelihood: null,
              ratingConfirmed: false,
              ratingRationale: "",
              events: [],
              note: "",
              assessedBy: "",
              assessedAt: null,
            }
          );
        },

        patchSystem: (discipline, system, p) => {
          const key = `${discipline}|${system}`;
          const next: SystemAssessment = {
            ...get().systemAssessment(discipline, system),
            ...p,
            updatedAt: Date.now(),
          };
          /* WHO AGREED IT AND WHEN, stamped by the tap that confirms the
             rating and by nothing else. A stamp written on every keystroke
             would say the rating was agreed at the moment somebody fixed a
             typo in the rationale. */
          if (p.ratingConfirmed === true) {
            next.assessedBy = get().auditor;
            next.assessedAt = Date.now();
          }
          writeScope((d) => ({ systems: { ...(d.systems ?? {}), [key]: next } }));
          set({ lastSavedAt: Date.now() });
        },

        addSystemEvent: (discipline, system, event, note) => {
          const text = event.trim();
          if (!text) return "";
          const cur = get().systemAssessment(discipline, system);
          const item: PossibleEvent = {
            id: `EV-${uid().toUpperCase().slice(0, 5)}`,
            event: text,
            /* NEVER RATED ON ITS OWN — see PossibleEvent's own header. The
               asset system's severity/likelihood is the rating of record. */
            likelihood: null,
            note: note?.trim() ?? "",
            rootCauses: [],
            actions: [],
            createdAt: Date.now(),
            createdBy: get().auditor,
          };
          get().patchSystem(discipline, system, { events: [...cur.events, item] });
          return item.id;
        },

        patchSystemEvent: (discipline, system, id, p) => {
          const cur = get().systemAssessment(discipline, system);
          get().patchSystem(discipline, system, {
            events: cur.events.map((e) =>
              e.id === id ? { ...e, ...p, updatedAt: Date.now() } : e
            ),
          });
        },

        removeSystemEvent: (discipline, system, id) => {
          const cur = get().systemAssessment(discipline, system);
          get().patchSystem(discipline, system, {
            events: cur.events.filter((e) => e.id !== id),
          });
        },

        addSystemEventRootCause: (discipline, system, eventId, cause, note) => {
          const text = cause.trim();
          if (!text) return "";
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return "";
          /* Recorded once per hazard. Pressing an ACSA cause that is already
             on this event's own list is a mis-tap, not a second cause — the
             same wording recurring on a DIFFERENT event is fine and expected,
             see PossibleEvent's own header. */
          const already = (ev.rootCauses ?? []).find((r) => r.cause === text);
          if (already) return already.id;
          const item: RootCauseNote = {
            id: `RC-${uid().toUpperCase().slice(0, 5)}`,
            cause: text,
            note: note?.trim() ?? "",
            createdAt: Date.now(),
            createdBy: get().auditor,
          };
          get().patchSystemEvent(discipline, system, eventId, {
            rootCauses: [...(ev.rootCauses ?? []), item],
          });
          return item.id;
        },

        patchSystemEventRootCause: (discipline, system, eventId, id, p) => {
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return;
          get().patchSystemEvent(discipline, system, eventId, {
            rootCauses: (ev.rootCauses ?? []).map((r) => (r.id === id ? { ...r, ...p } : r)),
          });
        },

        removeSystemEventRootCause: (discipline, system, eventId, id) => {
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return;
          get().patchSystemEvent(discipline, system, eventId, {
            rootCauses: (ev.rootCauses ?? []).filter((r) => r.id !== id),
          });
        },

        addSystemEventAction: (discipline, system, eventId, action) => {
          const text = action.trim();
          if (!text) return "";
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return "";
          const item: MitigationAction = {
            id: `MA-${uid().toUpperCase().slice(0, 5)}`,
            action: text,
            /* NO OWNER AND NO DATE BY DEFAULT, deliberately. Defaulting the
               owner to whoever typed it puts a name against a job nobody
               accepted, and a target date nobody agreed is worse than a blank
               the screen can flag. */
            owner: "",
            dueDate: "",
            status: "Open",
            createdAt: Date.now(),
            createdBy: get().auditor,
          };
          get().patchSystemEvent(discipline, system, eventId, {
            actions: [...(ev.actions ?? []), item],
          });
          return item.id;
        },

        patchSystemEventAction: (discipline, system, eventId, id, p) => {
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return;
          get().patchSystemEvent(discipline, system, eventId, {
            actions: (ev.actions ?? []).map((a) =>
              a.id === id ? { ...a, ...p, updatedAt: Date.now() } : a
            ),
          });
        },

        removeSystemEventAction: (discipline, system, eventId, id) => {
          const cur = get().systemAssessment(discipline, system);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!ev) return;
          get().patchSystemEvent(discipline, system, eventId, {
            actions: (ev.actions ?? []).filter((a) => a.id !== id),
          });
        },

        assignUnassignedRootCause: (discipline, system, causeId, eventId) => {
          const cur = get().systemAssessment(discipline, system);
          const pool = cur.unassignedRootCauses ?? [];
          const item = pool.find((r) => r.id === causeId);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!item || !ev) return;
          get().patchSystem(discipline, system, {
            unassignedRootCauses: pool.filter((r) => r.id !== causeId),
          });
          get().patchSystemEvent(discipline, system, eventId, {
            rootCauses: [...(ev.rootCauses ?? []), item],
          });
        },

        assignUnassignedAction: (discipline, system, actionId, eventId) => {
          const cur = get().systemAssessment(discipline, system);
          const pool = cur.unassignedActions ?? [];
          const item = pool.find((a) => a.id === actionId);
          const ev = cur.events.find((e) => e.id === eventId);
          if (!item || !ev) return;
          get().patchSystem(discipline, system, {
            unassignedActions: pool.filter((a) => a.id !== actionId),
          });
          get().patchSystemEvent(discipline, system, eventId, {
            actions: [...(ev.actions ?? []), item],
          });
        },

        removeUnassignedRootCause: (discipline, system, causeId) => {
          const cur = get().systemAssessment(discipline, system);
          get().patchSystem(discipline, system, {
            unassignedRootCauses: (cur.unassignedRootCauses ?? []).filter(
              (r) => r.id !== causeId
            ),
          });
        },

        removeUnassignedAction: (discipline, system, actionId) => {
          const cur = get().systemAssessment(discipline, system);
          get().patchSystem(discipline, system, {
            unassignedActions: (cur.unassignedActions ?? []).filter((a) => a.id !== actionId),
          });
        },

        feedbackFor: (checkId) => get().visitData().feedback?.[checkId] ?? [],

        addFeedback: (checkId, text) => {
          const body = text.trim();
          if (!body) return;
          const note: FeedbackNote = {
            id: `FB-${uid()}`,
            checkId,
            text: body,
            author: get().auditor,
            role: get().role,
            createdAt: Date.now(),
            resolvedAt: null,
          };
          writeScope((d) => ({
            feedback: {
              ...(d.feedback ?? {}),
              [checkId]: [...(d.feedback?.[checkId] ?? []), note],
            },
          }));
          set({ lastSavedAt: Date.now() });
        },

        /* ------------------------------------------------------------------
           Two auditors, one audit.

           The audit lives in this device's IndexedDB and nowhere else, which
           is right for an apron with no signal and wrong for a team. Until the
           shared record exists, this pair is how a day's work comes back
           together: each auditor exports, one device imports the rest.

           The rules live in src/lib/merge.ts and the important one is that
           nothing is lost quietly — evidence is unioned rather than
           overwritten, and where both devices changed the same record the
           report names it. ------------------------------------------------ */

        exportBundle: () => {
          const s = get();
          const d = s.visitData();
          /* BY ENTITY ONLY — see the matching note on shared.ts's rowsToPush.
             A finding carried forward from an earlier visit and touched again
             here (a progress note, a verified closure) must travel too, or a
             device importing this bundle never sees the update. */
          const mine = (r: { entity: string }) => r.entity === s.entity;
          const findings = s.findings.filter(mine);
          const hazards = s.hazards.filter(mine);
          const photographsNotUploaded = Object.values(d.responses).reduce(
            (n, r) =>
              n +
              (r.attachments ?? []).filter((a) => a.kind === "photo" && !a.cloudUrl).length,
            0
          );
          return {
            meta: {
              kind: BUNDLE_KIND,
              version: BUNDLE_VERSION,
              entity: s.entity,
              visit: s.visit,
              exportedBy: s.auditor || "unnamed",
              exportedAt: Date.now(),
              counts: {
                responses: Object.keys(d.responses).length,
                findings: findings.length,
                hazards: hazards.length,
                verifications: Object.keys(d.verifications).length,
              },
              photographsNotUploaded,
            },
            visit: d,
            findings,
            hazards,
            safetyFindings: s.safetyFindings.filter(mine),
            interviewDays: s.interviewDays.filter(mine),
            siteDays: s.siteDays.filter(mine),
            evidenceItems: s.evidenceItems.filter(mine),
            ppeChecks: s.ppeChecks.filter(mine),
            siteAccessLogs: s.siteAccessLogs.filter(mine),
            toolboxTalks: s.toolboxTalks.filter(mine),
            incidentReports: s.incidentReports.filter(mine),
            attendanceRegisters: s.attendanceRegisters.filter(mine),
          };
        },

        importBundle: (b) => {
          const s = get();
          const no = refuse(b, { entity: s.entity, visit: s.visit });
          if (no) return no;
          /* Findings and hazards are flat across the whole programme, so the
             merge is handed only this entity's and the rest are carried through
             untouched — a merge of King Shaka must not reorder Cape Town.
             BY ENTITY ONLY, NOT originVisit — see the note on rowsToPush in
             shared.ts. A finding raised at an earlier visit and carried
             forward is still this entity's, and excluding it here was worse
             than the push-side bug: `theirs` could carry an update to it (its
             own id, same entity, older originVisit), find no match in a
             narrower `mine`, and get added a second time — the same finding
             twice in the array, once stale from `elsewhere` and once fresh
             from the merge. */
          const mine = (r: { entity: string }) => r.entity === s.entity;
          const notMine = <T extends { entity: string }>(list: T[]) => list.filter((r) => !mine(r));
          const elsewhere = {
            findings: notMine(s.findings),
            hazards: notMine(s.hazards),
            safetyFindings: notMine(s.safetyFindings),
            interviewDays: notMine(s.interviewDays),
            siteDays: notMine(s.siteDays),
            evidenceItems: notMine(s.evidenceItems),
            ppeChecks: notMine(s.ppeChecks),
            siteAccessLogs: notMine(s.siteAccessLogs),
            toolboxTalks: notMine(s.toolboxTalks),
            incidentReports: notMine(s.incidentReports),
            attendanceRegisters: notMine(s.attendanceRegisters),
          };
          const result = mergeBundle(
            {
              entity: s.entity,
              visit: s.visit,
              visitData: s.visitData(),
              findings: s.findings.filter(mine),
              hazards: s.hazards.filter(mine),
              safetyFindings: s.safetyFindings.filter(mine),
              interviewDays: s.interviewDays.filter(mine),
              siteDays: s.siteDays.filter(mine),
              evidenceItems: s.evidenceItems.filter(mine),
              ppeChecks: s.ppeChecks.filter(mine),
              siteAccessLogs: s.siteAccessLogs.filter(mine),
              toolboxTalks: s.toolboxTalks.filter(mine),
              incidentReports: s.incidentReports.filter(mine),
              attendanceRegisters: s.attendanceRegisters.filter(mine),
            },
            b
          );
          set((st) => ({
            byVisit: { ...st.byVisit, [scopeKey(s.entity, s.visit)]: result.visitData },
            findings: [...elsewhere.findings, ...result.findings],
            hazards: [...elsewhere.hazards, ...result.hazards],
            safetyFindings: [...elsewhere.safetyFindings, ...result.safetyFindings],
            interviewDays: [...elsewhere.interviewDays, ...result.interviewDays],
            siteDays: [...elsewhere.siteDays, ...result.siteDays],
            evidenceItems: [...elsewhere.evidenceItems, ...result.evidenceItems],
            ppeChecks: [...elsewhere.ppeChecks, ...result.ppeChecks],
            siteAccessLogs: [...elsewhere.siteAccessLogs, ...result.siteAccessLogs],
            toolboxTalks: [...elsewhere.toolboxTalks, ...result.toolboxTalks],
            incidentReports: [...elsewhere.incidentReports, ...result.incidentReports],
            attendanceRegisters: [...elsewhere.attendanceRegisters, ...result.attendanceRegisters],
            lastSavedAt: Date.now(),
          }));
          return result.report;
        },

        toggleFeedbackResolved: (checkId, id) =>
          writeScope((d) => ({
            feedback: {
              ...(d.feedback ?? {}),
              [checkId]: (d.feedback?.[checkId] ?? []).map((n) =>
                n.id === id ? { ...n, resolvedAt: n.resolvedAt ? null : Date.now() } : n
              ),
            },
          })),

        removeFeedback: (checkId, id) =>
          writeScope((d) => ({
            feedback: {
              ...(d.feedback ?? {}),
              [checkId]: (d.feedback?.[checkId] ?? []).filter((n) => n.id !== id),
            },
          })),

        /* ---------- things seen on the walk ----------

           Scoped to the visit like a response, because an observation made at
           King Shaka in September is not something Cape Town has to account
           for. Stored as a list rather than a map: there is no natural key,
           and the order they were recorded in is the order they were seen. */

        adhoc: () => get().visitData().adhoc ?? [],

        /* AN ITEM CAPTURED NON-COMPLIANT RAISES ITS OWN FINDING — GUARANTEED
           HERE, not in a UI component. Sarel: "we moved away from using the
           field for add finding. if something is captured as non-compliant
           it should automatically be set as a finding." This used to live
           only inside AddItemSheet.tsx's own save()/OutcomeControl handlers,
           which meant anything that set outcome "NC" any other way — a
           different screen, an import script, a future UI — silently
           skipped it: an NC walk item with nobody having raised it is
           exactly the gap that matters. Centred here, addAdhoc (an item
           created already Non-compliant) and updateAdhoc (one changed to it
           afterward) both go through this, once, the same shape
           AddItemSheet.tsx used to build by hand. Not for anything else —
           plenty of what is worth recording on a walk is context, and a
           register that raises a finding for every observation is a
           register nobody can work through; NC alone is where the decision
           is already made. */
        raiseFindingFromAdhoc: (item) =>
          get().addFinding({
            checkId: null,
            discipline: item.discipline ?? "",
            system: item.system ?? "",
            area: item.area,
            title: "Seen on the walk",
            description: item.description,
            issueIndex: null,
            severity: null,
            likelihood: null,
            ratingConfirmed: false,
            rootCause: "",
            actions: [],
            actionStatus: "Open",
            originVisit: get().visit,
            priorRating: null,
            suggestedEvent: "",
            progress: [],
            adHoc: true,
            createdBy: get().auditor,
            attachments: [],
          }),

        /* THE CHECK-POINT EQUIVALENT, for setCompliance's own "Non-compliant
           becomes a finding" rule — see that function's doc comment for why
           it exists and when it is (and is not) called. Same shape as
           raiseFindingFromAdhoc above, seeded from the REGISTER check's own
           text rather than a walk item's, and `checkId` set rather than
           null — `adHoc: false`, because this came off the 324-check
           register, not something seen free-form on the walk. `title` falls
           back to a plain label rather than the check's own requirement text
           being silently blank if the register entry is ever missing one. */
        raiseFindingFromCheck: (checkId, type) => {
          const c = checkById.get(checkId);
          const r = get().response(checkId);
          return get().addFinding({
            ...(type === "observation" ? { findingType: "observation" as const } : {}),
            checkId,
            discipline: c?.discipline ?? "",
            system: c?.system ?? "",
            area: c?.area ?? "",
            title: c?.requirement || (type === "observation" ? "Observation" : "Not compliant"),
            description: r.observation || c?.requirement || "",
            issueIndex: null,
            severity: null,
            likelihood: null,
            ratingConfirmed: false,
            rootCause: "",
            actions: [],
            actionStatus: "Open",
            originVisit: get().visit,
            priorRating: null,
            suggestedEvent: "",
            progress: [],
            adHoc: false,
            createdBy: get().auditor,
            attachments: [],
          });
        },

        addAdhoc: (a) => {
          /* WALK-, and random. A sequential number would read better and merge
             worse: two auditors on two devices would both mint WALK-03, the
             merge keys on id, and one of the two observations would vanish
             without anything saying so. Same reason findings are F-xxxxx. */
          const id = `WALK-${uid().toUpperCase().slice(0, 5)}`;
          const item = { ...a, id, createdAt: Date.now(), updatedAt: Date.now() };
          writeScope((d) => ({
            adhoc: [...(d.adhoc ?? []), item],
          }));
          set({ lastSavedAt: Date.now() });
          if ((a.outcome === "NC" || a.outcome === "OBS") && a.findingId == null) {
            const findingId = get().raiseFindingFromAdhoc(item);
            get().updateAdhoc(id, { findingId });
          }
          return id;
        },

        updateAdhoc: (id, p) => {
          writeScope((d) => ({
            adhoc: (d.adhoc ?? []).map((x) =>
              x.id === id ? { ...x, ...p, updatedAt: Date.now() } : x
            ),
          }));
          /* `p.findingId === undefined` — a caller that explicitly sets
             findingId in the same patch (including this function's own
             follow-up write just above) already decided; this must not
             override it or recurse. Read the MERGED item back from the
             store rather than `p` alone, so a patch that only touches
             outcome still raises from the item's current description/
             discipline/system/area, not from an empty one. */
          if ((p.outcome === "NC" || p.outcome === "OBS") && p.findingId === undefined) {
            const item = (get().visitData().adhoc ?? []).find((x) => x.id === id);
            if (item && item.findingId == null) {
              const findingId = get().raiseFindingFromAdhoc(item);
              get().updateAdhoc(id, { findingId });
            }
          }
        },

        /* THE ONE-TIME CATCH-UP the NC-auto-raises guarantee above cannot give
           itself. An internal (Internal Working Area) item marked NC BEFORE
           that guarantee existed got no finding at the time, and nothing
           about it has changed since — so it sits forever exactly as
           sharepoint.ts's externallyVisible() describes: internal and
           un-findinged, invisible to every sync this visit ever runs, no
           matter how many times. The guarantee only fires on a WRITE
           (addAdhoc/updateAdhoc), and nobody is obliged to re-open an old
           item just to trigger one.
           This is that write, done once, for every item already stuck this
           way on the current visit — the same raiseFindingFromAdhoc shape as
           if somebody had set outcome to NC on each by hand today. Returns
           the count so the caller (SyncPanel, next to the warning this
           exact gap produces) can say how many it fixed.
           excludedDisciplines — SAME RULE, SAME EXCLUSION, AS THE WARNING
           THIS BUTTON ANSWERS (sharepoint.ts's own internalNcNoFinding).
           Raising a finding is a real, visible write to the Findings
           register — not something "held back this run" may still trigger
           quietly just because the item's photos would not have synced
           this run either. Without this, the button could raise more
           findings than the number the warning showed, for a discipline
           the auditor explicitly asked this sync to leave alone. */
        backfillInternalNcFindings: (excludedDisciplines) => {
          const excluded = new Set(excludedDisciplines ?? []);
          const stuck = (get().visitData().adhoc ?? []).filter(
            (a) =>
              a.internal &&
              (a.outcome === "NC" || a.outcome === "OBS") &&
              a.findingId == null &&
              !(a.discipline && excluded.has(a.discipline))
          );
          for (const item of stuck) {
            const findingId = get().raiseFindingFromAdhoc(item);
            get().updateAdhoc(item.id, { findingId });
          }
          return stuck.length;
        },

        bulkLinkAdhocToCheck: (ids, checkId) => {
          const byId = new Map((get().visitData().adhoc ?? []).map((a) => [a.id, a]));
          const targets = ids.filter((id) => byId.has(id) && byId.get(id)!.checkId !== checkId);
          for (const id of targets) get().updateAdhoc(id, { checkId });
          return targets.length;
        },

        removeAdhoc: (id) => {
          /* The bytes go with it. An orphaned blob is invisible and counts
             against the storage budget forever. */
          const item = (get().visitData().adhoc ?? []).find((x) => x.id === id);
          const keys = (item?.attachments ?? []).map((a) => a.blobKey).filter(Boolean) as string[];
          if (keys.length) void delBlobs(keys);
          writeScope((d) => ({ adhoc: (d.adhoc ?? []).filter((x) => x.id !== id) }));
        },

        addAdhocAttachment: (id, a) => {
          const item = (get().visitData().adhoc ?? []).find((x) => x.id === id);
          if (!item) return;
          get().updateAdhoc(id, {
            attachments: [
              ...item.attachments,
              {
                ...a,
                id: uid(),
                /* The item's own id is the prefix, so a walk photograph reads
                   WALK-A3F2K_P01 and can never be mistaken in the zip for one
                   attached to a register check-point. */
                ...(a.kind === "photo" ? { ref: nextPhotoRef(id, item.attachments) } : {}),
                createdAt: Date.now(),
              },
            ],
          });
        },

        updateAdhocAttachment: (id, attachmentId, patch) => {
          const item = (get().visitData().adhoc ?? []).find((x) => x.id === id);
          if (!item) return;
          /* Same stripping as updateAttachment: id, blobKey and createdAt
             identify the photograph and point at its bytes, so a caller passing
             them would be renaming the evidence. */
          const { id: _i, blobKey: _b, createdAt: _c, ...safe } = patch;
          void _i; void _b; void _c;
          get().updateAdhoc(id, {
            attachments: item.attachments.map((x) =>
              x.id === attachmentId ? { ...x, ...safe } : x
            ),
          });
        },

        removeAdhocAttachment: (id, attachmentId) => {
          const item = (get().visitData().adhoc ?? []).find((x) => x.id === id);
          if (!item) return;
          const a = item.attachments.find((x) => x.id === attachmentId);
          if (a?.blobKey) void delBlob(a.blobKey);
          get().updateAdhoc(id, {
            attachments: item.attachments.filter((x) => x.id !== attachmentId),
          });
        },

        addCapture: (c) =>
          writeScope((d) => ({
            captures: [...d.captures, { ...c, id: `CAP-${uid()}`, createdAt: Date.now() }],
          })),

        updateCapture: (captureId, patch) =>
          writeScope((d) => ({
            captures: d.captures.map((c) => (c.id === captureId ? { ...c, ...patch } : c)),
          })),

        assignCapture: (captureId, checkId) => {
          const cap = get().visitData().captures.find((c) => c.id === captureId);
          if (!cap) return;
          /* The attachment takes over the capture's blobKey — the bytes are not
             copied and must not be deleted. dropCapture removes the tray record
             only; discardCapture is the one that deletes media. */
          get().addAttachment(checkId, capturePayload(cap));
          get().dropCapture(captureId);
        },

        promoteCaptureToIssue: (captureId, patch) => {
          const cap = get().visitData().captures.find((c) => c.id === captureId);
          if (!cap) return "";
          const id = get().addAdhoc({
            origin: "field",
            description: patch.description,
            discipline: patch.discipline ?? null,
            system: patch.system ?? null,
            /* "Unspecified" is addCapture's own placeholder (the photo/add
               bar's camera button) — a real area/system name carries over,
               that placeholder does not. */
            area: cap.area?.trim() && cap.area !== "Unspecified" ? cap.area : "",
            outcome: null,
            note: "",
            attachments: [],
            findingId: null,
            createdBy: cap.createdBy,
          });
          get().addAdhocAttachment(id, capturePayload(cap));
          get().dropCapture(captureId);
          return id;
        },

        dropCapture: (captureId) =>
          writeScope((d) => ({ captures: d.captures.filter((c) => c.id !== captureId) })),

        discardCapture: (captureId) => {
          const cap = get().visitData().captures.find((c) => c.id === captureId);
          if (cap?.blobKey) void delBlob(cap.blobKey);
          get().dropCapture(captureId);
        },

        resetVisit: () => {
          const s = get();
          const key = scopeKey(s.entity, s.visit);
          const data = s.byVisit[key];
          const mine = <T extends { entity: string; originVisit: string }>(r: T) =>
            r.entity === s.entity && r.originVisit === s.visit;
          /* Every flat, entity+visit-scoped record this visit holds — HIRA and
             every Tier 1 form (ISF, interviews, site days/diary, PPE, site
             access, toolbox talks, incident reports, attendance registers) —
             alongside `findings`, which this already cleared. Missing any of
             these was a real bug: "Start again" for one visit left every one
             of them untouched, so HIRA and the tablet forms kept showing a
             visit that was supposedly just cleared. */
          const scoped = {
            hazards: s.hazards.filter(mine),
            safetyFindings: s.safetyFindings.filter(mine),
            interviewDays: s.interviewDays.filter(mine),
            siteDays: s.siteDays.filter(mine),
            evidenceItems: s.evidenceItems.filter(mine),
            ppeChecks: s.ppeChecks.filter(mine),
            siteAccessLogs: s.siteAccessLogs.filter(mine),
            toolboxTalks: s.toolboxTalks.filter(mine),
            incidentReports: s.incidentReports.filter(mine),
            attendanceRegisters: s.attendanceRegisters.filter(mine),
          };
          /* syncRuns, and pendingLabelFixes alongside it, are DELIBERATELY
             ABSENT from `scoped` and from the set() below. Both are records
             of what already happened to real SharePoint data, independent of
             whether this visit's local draft gets reset — wiping either here
             would destroy exactly the trail (or the still-open fix) an audit
             log exists to keep. */
          /* Drop this visit's media before its records go, or the blobs become
             orphans nothing can reach and nothing will clean up. */
          if (data) {
            const keys = [
              ...Object.values(data.responses).flatMap((r) =>
                r.attachments.map((a) => a.blobKey)
              ),
              ...Object.values(data.verifications).flatMap((v) =>
                v.attachments.map((a) => a.blobKey)
              ),
              ...data.captures.map((c) => c.blobKey),
              ...(data.adhoc ?? []).flatMap((x) => x.attachments.map((a) => a.blobKey)),
            ].filter((k): k is string => !!k);
            if (keys.length) void delBlobs(keys);
          }
          /* Same reasoning, for the records above — collected generically
             rather than per field, since each form nests its attachments and
             signatures differently. */
          const formKeys = collectBlobKeys(Object.values(scoped)).filter(
            (k): k is string => !!k
          );
          if (formKeys.length) void delBlobs(formKeys);

          set((st) => {
            const rest = { ...st.byVisit };
            delete rest[key];
            return {
              byVisit: rest,
              findings: st.findings.filter(
                (f) => !(f.entity === st.entity && f.originVisit === st.visit)
              ),
              hazards: st.hazards.filter((r) => !mine(r)),
              safetyFindings: st.safetyFindings.filter((r) => !mine(r)),
              interviewDays: st.interviewDays.filter((r) => !mine(r)),
              siteDays: st.siteDays.filter((r) => !mine(r)),
              evidenceItems: st.evidenceItems.filter((r) => !mine(r)),
              ppeChecks: st.ppeChecks.filter((r) => !mine(r)),
              siteAccessLogs: st.siteAccessLogs.filter((r) => !mine(r)),
              toolboxTalks: st.toolboxTalks.filter((r) => !mine(r)),
              incidentReports: st.incidentReports.filter((r) => !mine(r)),
              attendanceRegisters: st.attendanceRegisters.filter((r) => !mine(r)),
              lastSavedAt: null,
            };
          });
        },

        resetEverything: () => {
          /* Sweeps the media prefix rather than walking the records, so a
             photograph whose record was already deleted goes too — covers
             every one of the arrays cleared below, however they nest their
             attachments and signatures. */
          void clearAllMedia();
          set({
            byVisit: {},
            findings: [],
            /* Same bug as resetVisit, wider: HIRA and every Tier 1 form were
               never part of "Everything" either, so a dry run's hazards and
               forms outlived a full reset. */
            hazards: [],
            safetyFindings: [],
            interviewDays: [],
            siteDays: [],
            evidenceItems: [],
            ppeChecks: [],
            siteAccessLogs: [],
            toolboxTalks: [],
            incidentReports: [],
            attendanceRegisters: [],
            /* syncRuns, and pendingLabelFixes with it, stay out of this reset
               too, same reasoning as resetVisit's — a dry run starting from
               nothing twice in a morning should not also forget that
               SharePoint already has real data in it from before, or that a
               photograph from it is still waiting on its columns. */
            lastSavedAt: null,
          });
        },
      };
    },
    {
      /* The app is called Squawk, but this key predates the name and must not
         change: it is what a tablet's captured audit is stored under, and
         renaming it would orphan every in-flight capture. */
      name: "acsa-assurance-v1",
      storage: createJSONStorage(() => idbStorage),
      /* Bump this whenever a persisted shape changes, and migrate rather than
         discard — a tablet may be carrying a half-captured audit. */
      version: 45,
      /* Runs on EVERY load, unlike migrate() which only runs when the stored
         version is older. A finding saved without its photo list (122 of them
         on Sarel's tablet, from a bulk record made 30-31 Oct 2026) crashed the
         Issues page for the whole airport, and no version bump would have
         reached a record that was already at the current version. Healing here
         needs no new migration version. */
      merge: (persisted: unknown, current: State) => {
        const merged = { ...current, ...((persisted as Partial<State> | null) ?? {}) } as State;
        if (
          Array.isArray(merged.findings) &&
          merged.findings.some((f) => !Array.isArray(f.attachments))
        ) {
          merged.findings = merged.findings.map(normalizeFinding);
        }
        /* Untagged findings join the one airport whose visit holds a response
           for the same check (merge.ts adoptUntaggedFindings). */
        if (Array.isArray(merged.findings)) {
          merged.findings = adoptUntaggedFindings(merged.findings, merged.byVisit);
          merged.findings = compactPullInClones(merged.findings);
          /* A check id written with another airport's prefix (KSIA-PSR-036 on an
             ORTIA finding: the register is numbered KSIA- internally) is rewritten
             to this airport's. Runs on every load; changes nothing else. */
          if (merged.findings.some((f) => f.entity && (/[A-Z]{2,5}-[A-Z]{2,5}-\d/.test(f.title ?? "") || /[A-Z]{2,5}-[A-Z]{2,5}-\d/.test(f.description ?? "")))) {
            merged.findings = merged.findings.map((f) => {
              if (!f.entity) return f;
              const title = localiseRefsFor(f.title ?? "", f.entity);
              const description = localiseRefsFor(f.description ?? "", f.entity);
              return title === (f.title ?? "") && description === (f.description ?? "") ? f : { ...f, title, description: f.description == null ? f.description : description };
            });
          }
        }
        return merged;
      },
      migrate: (persisted: unknown, from: number) => {
        const st = persisted as {
          dictation?: boolean;
          findings?: Finding[];
          hazards?: Hazard[];
          safetyFindings?: SafetyFinding[];
          interviewDays?: InterviewDay[];
          siteDays?: SiteDay[];
          evidenceItems?: EvidenceItem[];
          ppeChecks?: PpeCheck[];
          siteAccessLogs?: SiteAccessLog[];
          toolboxTalks?: ToolboxTalk[];
          incidentReports?: IncidentReport[];
          attendanceRegisters?: AttendanceRegister[];
          contacts?: Contact[];
          responses?: Record<string, Response>;
          verifications?: Record<string, Verification>;
          captures?: Capture[];
          byVisit?: Record<string, VisitData>;
          entity?: string;
          visit?: string;
          auditDateOverrides?: Record<string, AuditDateOverride>;
        } | null;
        if (!st) return st;
        if (from < 2 && Array.isArray(st.findings)) {
          st.findings = st.findings.map((f) => ({
            ...f,
            /* v1 linked a finding to its issue button through the title field.
               Recover the index where that legacy title survives, so untapping
               the button still withdraws the right finding. */
            issueIndex:
              f.issueIndex ??
              (typeof f.title === "string" && /^#\d+$/.test(f.title)
                ? Number(f.title.slice(1))
                : null),
            /* v1 could not tell a suggested rating from an agreed one. Treat
               every carried-over rating as unconfirmed so the group re-agrees
               it rather than inheriting a number nobody decided. */
            ratingConfirmed: f.ratingConfirmed ?? false,
          }));
        }
        if (from < 3 && Array.isArray(st.findings)) {
          /* v2 carried a generic severity/likelihood scale. B170 001M's wording
             is different and, at level 3, means the opposite of what the old
             label said. Migrate by POSITION — the letter and number someone
             chose are what carry meaning — and clear ratingConfirmed, because a
             rating agreed against the wrong words was not agreed against ACSA's
             scale and the group should see it again. */
          const SEV: Record<string, Severity> = {
            A: "A - Catastrophic",
            B: "B - Hazardous",
            C: "C - Major",
            D: "D - Minor",
            E: "E - Negligible",
          };
          const LIK: Record<string, Likelihood> = {
            "1": "1 - Extremely Improbable",
            "2": "2 - Improbable",
            "3": "3 - Remote",
            "4": "4 - Occasional",
            "5": "5 - Frequent",
          };
          st.findings = st.findings.map((f) => ({
            ...f,
            severity: f.severity ? (SEV[f.severity.charAt(0)] ?? null) : null,
            likelihood: f.likelihood ? (LIK[f.likelihood.charAt(0)] ?? null) : null,
            ratingConfirmed: false,
          }));
        }
        if (from < 4) {
          /* v3 and earlier could not record. "Voice note" wrote a fixed
             durationSec and a transcript lifted from the Answer Library;
             "Photo" wrote a filename and no image. Those records describe
             evidence that was never captured, so mark them unavailable —
             the UI shows them struck through with the reason. Deleting them
             instead would quietly shrink an attachment count an auditor may
             already have reported. */
          const markLegacy = <T extends { blobKey?: string; dataUrl?: string }>(a: T): T => ({
            ...a,
            unavailable: !a.blobKey && !a.dataUrl,
          });
          if (st.responses) {
            st.responses = Object.fromEntries(
              Object.entries(st.responses).map(([k, r]) => [
                k,
                {
                  ...r,
                  attachments: Array.isArray(r.attachments)
                    ? r.attachments.map(markLegacy)
                    : [],
                },
              ])
            );
          }
          if (Array.isArray(st.captures)) st.captures = st.captures.map(markLegacy);
        }
        if (from < 5) {
          /* v4 and earlier held exactly one audit: responses keyed by checkId,
             verifications by pf, with no entity or visit anywhere. Everything
             on a tablet at that version was captured at the entity and visit
             the programme file named, so that is the scope it moves into. No
             data is dropped — it is filed where it belongs. */
          const key = scopeKey(CURRENT_ENTITY_CODE, CURRENT_VISIT_ID);
          st.byVisit = {
            [key]: {
              responses: st.responses ?? {},
              verifications: st.verifications ?? {},
              captures: st.captures ?? [],
            },
          };
          st.entity = CURRENT_ENTITY_CODE;
          st.visit = CURRENT_VISIT_ID;
          if (Array.isArray(st.findings)) {
            st.findings = st.findings.map((f) => ({
              ...f,
              entity: f.entity ?? CURRENT_ENTITY_CODE,
              originVisit: f.originVisit || CURRENT_VISIT_ID,
            }));
          }
          delete st.responses;
          delete st.verifications;
          delete st.captures;
        }
        if (from < 6) {
          /* v5 and earlier had one `captured` flag set by whichever screen
             saved first. Which half that was is not recorded anywhere, so it
             cannot be recovered — and guessing costs more than it saves.

             A check with only one mode is unambiguous: the flag can only have
             meant that mode, so it moves there. A check needing both is
             carried to the DESK half only. Claiming the field half would be
             asserting that somebody walked out and looked at the asset, which
             is exactly the kind of invented evidence this application exists
             not to produce. Some checks will therefore go from reading
             "captured" to reading "desk done · awaiting site" — that is the
             migration telling the truth, not losing work. */
          const walk = (rs: Record<string, Response>) =>
            Object.fromEntries(
              Object.entries(rs).map(([id, r]) => {
                const c = CHECKS.find((x) => x.id === id);
                const wasCaptured = !!(r as Response).captured;
                const desk = !c || needsDesk(c);
                const fieldOnly = !!c && needsField(c) && !needsDesk(c);
                const next: Response = {
                  ...r,
                  deskDoneBy: r.deskDoneBy ?? "",
                  deskDoneAt:
                    r.deskDoneAt ?? (wasCaptured && desk ? (r.capturedAt ?? Date.now()) : null),
                  fieldDoneBy: r.fieldDoneBy ?? "",
                  fieldDoneAt:
                    r.fieldDoneAt ??
                    (wasCaptured && fieldOnly ? (r.capturedAt ?? Date.now()) : null),
                };
                if (wasCaptured && !next.deskDoneBy && desk) next.deskDoneBy = r.capturedBy ?? "";
                if (wasCaptured && !next.fieldDoneBy && fieldOnly)
                  next.fieldDoneBy = r.capturedBy ?? "";
                next.captured = isComplete(id, next);
                return [id, next];
              })
            );
          if (st.byVisit) {
            st.byVisit = Object.fromEntries(
              Object.entries(st.byVisit).map(([k, d]) => [
                k,
                { ...d, responses: walk(d.responses ?? {}) },
              ])
            );
          }
        }
        if (from < 7) {
          /* v6 and earlier started the browser's dictation engine automatically
             whenever a voice note was recorded, which sent the auditor's speech
             to the browser vendor's service without anyone being told. A tablet
             upgrading in mid-audit lands with it OFF — the safe side of a
             consent question is off, and turning it back on is one tap in the
             panel. Nothing already captured changes: the audio and any
             transcript already taken are kept exactly as they are. */
          st.dictation = false;
        }
        if (from < 8) {
          /* Photographs captured before this were keyed only by a random id —
             `photo-k3j9x2mq` — which appears nowhere a person would look and
             cannot be cross-referenced from a workbook. Give them the reference
             they should always have had: the check-point's portal id and a
             sequence, in the order they were attached.

             This runs per scope, so a photograph keeps the site prefix of the
             audit it belongs to rather than the entity that happens to be open
             when the tablet upgrades. */
          for (const [key, d] of Object.entries(st.byVisit ?? {})) {
            const entityCode = key.split("/")[0];
            for (const [checkId, r] of Object.entries(d.responses ?? {})) {
              const prefix = portalIdFor(entityCode, checkId);
              let n = 0;
              r.attachments = (r.attachments ?? []).map((a) =>
                a.kind === "photo" && !a.ref
                  ? { ...a, ref: `${prefix}_P${String(++n).padStart(2, "0")}` }
                  : a
              );
            }
          }
        }
        if (from < 9) {
          /* The hazard register did not exist. Nothing to convert — a finding
             is not a hazard, and inventing the event a finding exposes is
             exactly the judgement this app leaves to a person. Existing
             findings get an empty suggestedEvent and the register starts
             empty. */
          st.hazards = st.hazards ?? [];
          if (Array.isArray(st.findings)) {
            st.findings = st.findings.map((f) => ({
              ...f,
              suggestedEvent: f.suggestedEvent ?? "",
            }));
          }
        }
        if (from < 10) {
          /* ACSA's ERM matrix arrived (J050 001FW cl. 9.2.2), so the field that
             stood in for it is renamed to the axis the instrument actually
             has. `ermSeverity` was always null — nothing could set it while the
             scale was unsupplied — so there is no value to carry, only a shape
             to correct. `ermLikelihoodAssumed` starts false: no likelihood has
             been carried across from B170 for any existing hazard. */
          if (Array.isArray(st.hazards)) {
            st.hazards = st.hazards.map((h) => {
              const { ermSeverity, ...rest } = h as Hazard & { ermSeverity?: unknown };
              void ermSeverity;
              return {
                ...rest,
                ermConsequence: null,
                ermLikelihood: null,
                ermConfirmed: false,
                ermLikelihoodAssumed: false,
              } as Hazard;
            });
          }
        }
        if (from < 11) {
          /* A consolidated hazard spans disciplines by nature — the same
             missing fuse was PF-02 to Electrical and PF-21 to Process Safety —
             so discipline and system go plural. `source` becomes `origin`,
             which can now say WHO raised it: a hazard ACSA add in the closing
             session is reported as theirs, and "manual" could not express
             that. Existing manual hazards become "tpjv", which is what they
             were; nothing is guessed into "acsa". */
          if (Array.isArray(st.hazards)) {
            st.hazards = st.hazards.map((h) => {
              const old = h as Hazard & {
                discipline?: string;
                system?: string;
                source?: string;
              };
              const { discipline, system, source, ...rest } = old;
              return {
                ...rest,
                disciplines: discipline ? [discipline] : (old.disciplines ?? []),
                systems: system ? [system] : (old.systems ?? []),
                origin: source === "consolidated" ? "consolidated" : "tpjv",
                occurrence: old.occurrence ?? "",
                ratingRationale: old.ratingRationale ?? "",
                progress: old.progress ?? [],
                immediate: old.immediate ?? false,
              } as Hazard;
            });
          }
        }
        if (from < 12) {
          /* A finding gets the same dated log a verification and a hazard
             already have. Absent means empty, which reads correctly as
             "nobody has updated it yet". */
          if (Array.isArray(st.findings)) {
            st.findings = st.findings.map((f) => ({ ...f, progress: f.progress ?? [] }));
          }
        }
        if (from < 14) {
          /* The Immediate Safety Findings slice. Absent on every tablet that
             hydrated before it existed, and `undefined.filter` is how a
             half-captured audit becomes a white screen on the apron. */
          if (!Array.isArray(st.safetyFindings)) st.safetyFindings = [];
        }
        if (from < 16) {
          /* The site-day slice. Same reasoning as 14 and 15, same failure if it
             is skipped: no key at all on a tablet that hydrated yesterday, and
             the register maps over it. */
          if (!Array.isArray(st.siteDays)) st.siteDays = [];
        }
        if (from < 17) {
          /* The evidence log. Same reasoning as 14, 15 and 16. */
          if (!Array.isArray(st.evidenceItems)) st.evidenceItems = [];
        }
        if (from < 18) {
          /* The interview register was rebuilt into a day-based shape on
             28 September 2026 — see src/lib/interviews.ts. The persisted key
             changed from `interviews` to `interviewDays`, so there is nothing
             to carry forward: any tablet on an older version simply gets an
             empty register, exactly as a tablet that predates the feature
             entirely would. */
          if (!Array.isArray(st.interviewDays)) st.interviewDays = [];
        }
        if (from < 19) {
          /* The people directory. Same reasoning as 14, 16 and 17: absent on
             every tablet that hydrated before it existed, and nothing here
             maps over it without a key to map over. */
          if (!Array.isArray(st.contacts)) st.contacts = [];
        }
        if (from < 20) {
          /* Hazardous events per asset system. Every SystemAssessment already
             on a tablet predates this field, and `.events` reads undefined
             rather than an array until this backfills it — the same failure
             mode as 14/16/17/19, one level deeper inside byVisit. */
          if (st.byVisit) {
            for (const key of Object.keys(st.byVisit)) {
              const systems = st.byVisit[key]?.systems;
              if (!systems) continue;
              for (const sk of Object.keys(systems)) {
                if (!Array.isArray(systems[sk].events)) systems[sk].events = [];
              }
            }
          }
        }
        if (from < 13) {
          /* updatedAt, back-filled — the field that makes two devices' work
             mergeable.
             
             It could have been left absent and read as 0, and everything would
             still merge correctly for anything captured from here on. But an
             audit half-captured on a tablet right now would then lose every
             one of its records to an emptier copy on another device, because
             0 loses to everything. So each record inherits the best timestamp
             it already carried: for a response the moment it was completed or
             either half was done, for a finding or a hazard when it was
             raised, for a verification when it was verified. None of those is
             exactly "when this last changed" — that is the point of adding the
             field — but each is the closest true thing already on the record,
             and it is a great deal closer than zero. */
          const stamp = (n: unknown) => (typeof n === "number" ? n : 0);
          if (st.byVisit) {
            for (const key of Object.keys(st.byVisit)) {
              const d = st.byVisit[key];
              if (d?.responses) {
                for (const id of Object.keys(d.responses)) {
                  const r = d.responses[id];
                  r.updatedAt =
                    r.updatedAt ??
                    Math.max(stamp(r.capturedAt), stamp(r.deskDoneAt), stamp(r.fieldDoneAt));
                }
              }
              if (d?.verifications) {
                for (const pf of Object.keys(d.verifications)) {
                  const v = d.verifications[pf];
                  v.updatedAt = v.updatedAt ?? stamp(v.verifiedAt);
                }
              }
            }
          }
          if (Array.isArray(st.findings)) {
            st.findings = st.findings.map((f) => ({
              ...f,
              updatedAt: f.updatedAt ?? stamp(f.createdAt),
            }));
          }
          if (Array.isArray(st.hazards)) {
            st.hazards = st.hazards.map((h) => ({
              ...h,
              updatedAt: h.updatedAt ?? stamp(h.createdAt),
            }));
          }
        }
        if (from < 21) {
          /* The PPE and site-access slices, absent on every tablet that
             hydrated before they existed — same failure mode as 14/16/17/19
             if skipped. And the header fields on the two existing day
             registers: a day opened before this reads `location`/`purpose`
             as undefined rather than empty string, which the screens now
             assume is a string to render into a text field. */
          if (!Array.isArray(st.ppeChecks)) st.ppeChecks = [];
          if (!Array.isArray(st.siteAccessLogs)) st.siteAccessLogs = [];
          if (Array.isArray(st.siteDays)) {
            st.siteDays = st.siteDays.map((d) => ({
              ...d,
              location: d.location ?? "",
              purpose: d.purpose ?? "",
            }));
          }
          if (Array.isArray(st.interviewDays)) {
            st.interviewDays = st.interviewDays.map((d) => ({
              ...d,
              location: d.location ?? "",
              purpose: d.purpose ?? "",
            }));
          }
        }
        if (from < 22) {
          /* The diary was rebuilt from one free-text field into dated,
             categorised entries. A day opened before this has
             `diaryEntries` absent, not empty — the screen maps over it and
             would white-screen the same way 14/16/17/19/21's slices would
             have. The old text is not discarded: a day that had something
             written in it gets exactly one entry carrying it forward,
             category "general" since nothing recorded which kind of thing
             it was, timed at whenever the day was opened since that is the
             closest true thing on the record. A day with nothing written
             gets an empty log, same as a tablet that never had the field. */
          if (Array.isArray(st.siteDays)) {
            st.siteDays = st.siteDays.map((d) => {
              const legacy = d as unknown as { diary?: string };
              const text = legacy.diary?.trim() ?? "";
              return {
                ...d,
                dayStart: d.dayStart ?? null,
                dayEnd: d.dayEnd ?? null,
                diarySignature: d.diarySignature ?? null,
                diaryEntries: Array.isArray(d.diaryEntries)
                  ? d.diaryEntries
                  : text
                    ? [
                        {
                          id: `${d.id}-legacy`,
                          category: "general" as const,
                          at: d.openedAt,
                          text,
                          attachments: [],
                          createdAt: d.openedAt,
                          updatedAt: d.openedAt,
                        },
                      ]
                    : [],
              };
            });
          }
        }
        if (from < 23) {
          /* The directory grew a company field — the employer, kept apart
             from department (the org unit within it) once ContactPicker
             started reading it for what every register already calls
             "organisation". A contact entered before this has no company on
             file, same as every other absent-means-empty string field in
             this store, not an undefined that reads() would crash on. */
          if (Array.isArray(st.contacts)) {
            st.contacts = st.contacts.map((c) => ({ ...c, company: c.company ?? "" }));
          }
        }
        if (from < 24) {
          /* The Immediate Safety Finding form grew a risk assessment
             (severity, likelihood, root cause, mitigating actions, an asset
             system), a fuller impact/location capture, and the authorised
             sign-off — Sarel's field list, 1 October 2026. An ISF raised
             before this has none of it on file, same absent-means-empty
             backfill every other field here gets, not an undefined that the
             new RecordActions block or isfSignedFieldsChanged() would choke
             on. */
          if (Array.isArray(st.safetyFindings)) {
            st.safetyFindings = st.safetyFindings.map((f) => ({
              ...f,
              recordedBy: f.recordedBy ?? f.raisedBy ?? "",
              locationDescription: f.locationDescription ?? "",
              assetSystems: Array.isArray(f.assetSystems)
                ? f.assetSystems
                : (f as unknown as { assetSystem?: string | null }).assetSystem
                  ? [(f as unknown as { assetSystem: string }).assetSystem]
                  : [],
              actualImpact: f.actualImpact ?? "",
              potentialImpact: f.potentialImpact ?? "",
              urgency: f.urgency ?? null,
              severity: f.severity ?? null,
              likelihood: f.likelihood ?? null,
              ratingConfirmed: f.ratingConfirmed ?? false,
              rootCause: f.rootCause ?? "",
              actions: Array.isArray(f.actions) ? f.actions : [],
              actionStatus: f.actionStatus ?? "Open",
              acsaManagerName: f.acsaManagerName ?? "",
              authorisedBy: f.authorisedBy ?? "",
              authorisedSignature: f.authorisedSignature ?? null,
            }));
          }
        }
        if (from < 25) {
          /* 30 September 2026's HIRA commit (f757e77) replaced Hazard's and
             Finding's single action/owner/dueDate with a list of mitigating
             actions, and gave Hazard its areas/otherImpacts fields — and
             shipped with no migration backfilling either. Every hazard or
             finding raised before that commit has actions/areas/otherImpacts
             all undefined, not empty, and RecordActions reads
             record.actions.length on every record it renders: that is how a
             hazard from last week turns the whole HIRA (and Asset Assurance)
             screen blank the moment it loads.
             normalizeHazard/normalizeFinding (merge.ts) do the actual
             backfill — the SAME function mergeBundle runs on every incoming
             bundle, because a file import or a row pulled from the Supabase
             shared record is exactly as old as whichever device or cloud row
             it came from and is never touched by this migrate(). Backfilling
             only here would leave a freshly-hydrated device correct right up
             until its next sync, which pulls the stale shape straight back
             in. */
          if (Array.isArray(st.hazards)) st.hazards = st.hazards.map(normalizeHazard);
          if (Array.isArray(st.findings)) st.findings = st.findings.map(normalizeFinding);
        }
        if (from < 26) {
          /* TK-003 forms 5, 6 and 8 — toolbox talks and incident/near-miss
             reports as new top-level slices, and daily closeout as fields
             added onto the existing SiteDay record. Same failure mode as
             every other "absent" migration above: a siteDay without the
             closeout fields reads them as undefined, and closeoutGaps()
             (src/lib/attendance.ts) calls .trim() on closeoutNotes
             unconditionally. */
          if (!Array.isArray(st.toolboxTalks)) st.toolboxTalks = [];
          if (!Array.isArray(st.incidentReports)) st.incidentReports = [];
          if (Array.isArray(st.siteDays)) {
            for (const d of st.siteDays) {
              const day = d as Partial<SiteDay>;
              if (day.closeoutFindingsToday === undefined) day.closeoutFindingsToday = null;
              if (day.closeoutAllLoggedSheet9 === undefined) day.closeoutAllLoggedSheet9 = null;
              if (day.closeoutNotes === undefined) day.closeoutNotes = "";
              if (day.closeoutLeadName === undefined) day.closeoutLeadName = "";
              if (day.closeoutLeadSignature === undefined) day.closeoutLeadSignature = null;
              if (day.closeoutAcsaName === undefined) day.closeoutAcsaName = "";
              if (day.closeoutAcsaSignature === undefined) day.closeoutAcsaSignature = null;
              if (day.closeoutClosedAt === undefined) day.closeoutClosedAt = null;
            }
          }
        }
        if (from < 27) {
          /* Evidence status, replacing the "compliant, evidence pending" and
             "not available" compliance options (Sarel, 2 October 2026:
             "remove that option... introduce an evidence functionality").
             Every response already on a tablet predates the two new fields,
             and the Evidence status panel reads r.evidenceStatus with no
             fallback — absent is a different answer from null, so this
             backfills the real default rather than leaving the key missing. */
          if (st.byVisit) {
            for (const key of Object.keys(st.byVisit)) {
              const responses = st.byVisit[key]?.responses;
              if (!responses) continue;
              for (const checkId of Object.keys(responses)) {
                const r = responses[checkId] as Partial<Response>;
                if (r.evidenceStatus === undefined) r.evidenceStatus = null;
                if (r.evidenceStatusNote === undefined) r.evidenceStatusNote = "";
              }
            }
          }
        }
        if (from < 28) {
          /* The attendance register, replacing SiteDay.entries as the live
             sign-in sheet (Sarel, 3 October 2026: "there must be an option
             to create a new attendance register... we can even create
             attendance registers ahead of time"). A new top-level
             collection, same pattern as toolboxTalks at `from < 26` — an
             old persisted state simply does not have the key yet.
             Contact also gains phone/email for the same feature; every
             contact already on file predates them. */
          if (!Array.isArray(st.attendanceRegisters)) st.attendanceRegisters = [];
          if (Array.isArray(st.contacts)) {
            for (const c of st.contacts) {
              const contact = c as Partial<Contact>;
              if (contact.phone === undefined) contact.phone = "";
              if (contact.email === undefined) contact.email = "";
            }
          }
        }
        if (from < 29 && Array.isArray(st.siteAccessLogs)) {
          /* Day/start/end and an observation note on the log itself (Sarel,
             4 October 2026: "allow adding day, start and end time, and site
             access observation notes"). openedAt already served as the
             start time; every log on file predates endTime and notes. */
          for (const l of st.siteAccessLogs) {
            const log = l as Partial<SiteAccessLog>;
            if (log.endTime === undefined) log.endTime = null;
            if (log.notes === undefined) log.notes = "";
          }
        }
        if (from < 30 && Array.isArray(st.siteDays)) {
          /* Per-entry evidence and the TPJV worked-by roster (Sarel,
             4 October 2026: "should be able to add multiple photos for each
             entry, also should be able to add a voice note... add a section
             to select which people worked on the project on the day from
             the TPJV team"). Every day and every entry on file predates
             both. */
          for (const d of st.siteDays) {
            const day = d as Partial<SiteDay>;
            if (!Array.isArray(day.workedBy)) day.workedBy = [];
            if (Array.isArray(day.diaryEntries)) {
              for (const e of day.diaryEntries) {
                const entry = e as Partial<DiaryEntry>;
                if (!Array.isArray(entry.attachments)) entry.attachments = [];
              }
            }
          }
        }
        if (from < 31 && st.byVisit) {
          /* DECISION REVERSED. evidenceStatusNote used to double as both
             specificNotAvailable's list and toBeProvided's own — one field
             read two ways, so switching between the two statuses showed
             the same items under a different heading rather than two
             genuinely separate lists (Sarel, 4 October 2026: "the list of
             evidence for evidence pending and specific evidence not
             availbale is two seperate lists, allow to keep seperate
             lists"). Every response on file predates evidencePendingNote;
             whatever it was carrying under toBeProvided before this split
             stays where it was — on evidenceStatusNote, now
             specificNotAvailable's alone — rather than being guessed into
             the new field, since there is no way to tell from here which
             status it was typed under. */
          for (const key of Object.keys(st.byVisit)) {
            const responses = st.byVisit[key]?.responses;
            if (!responses) continue;
            for (const checkId of Object.keys(responses)) {
              const r = responses[checkId] as Partial<Response>;
              if (r.evidencePendingNote === undefined) r.evidencePendingNote = "";
            }
          }
        }
        if (from < 32 && Array.isArray(st.safetyFindings)) {
          /* assetSystem (one) became assetSystems (several) — Sarel: "asset
             system should be a multi select." Every ISF raised between v24
             (when the field was introduced) and here already has the old
             singular field backfilled to a real string-or-null by that
             migration, so unlike v24's own defensive read of possibly-raw
             JSON, this only has that one known shape to convert: carry the
             single value forward as a one-item list rather than discard it. */
          for (const f of st.safetyFindings) {
            const finding = f as Partial<SafetyFinding> & { assetSystem?: string | null };
            if (!Array.isArray(finding.assetSystems)) {
              finding.assetSystems = finding.assetSystem ? [finding.assetSystem] : [];
            }
          }
        }
        if (from < 33 && st.byVisit) {
          /* evidenceProves/evidenceVerdict, replacing "Evidence to request",
             "Likely answers" and "Issues found" on the check screen (Sarel:
             remove those three tabs; the evidence question becomes "what
             does it prove", not "what did we ask for"). Every response
             already on a tablet predates both fields, and the new Evidence
             status panel reads them with no fallback — same backfill shape
             as v27's evidenceStatus, for the same reason: absent is a
             different answer from "nothing typed yet." */
          for (const key of Object.keys(st.byVisit)) {
            const responses = st.byVisit[key]?.responses;
            if (!responses) continue;
            for (const checkId of Object.keys(responses)) {
              const r = responses[checkId] as Partial<Response>;
              if (r.evidenceProves === undefined) r.evidenceProves = "";
              if (r.evidenceVerdict === undefined) r.evidenceVerdict = null;
            }
          }
        }
        if (from < 34 && st.byVisit) {
          /* combinedComment/combinedCommentAt, for the "AI merge" action that
             drafts one comment from observation, evidenceProves and any
             findings against the check. Every response already on a tablet
             predates both fields — same backfill shape as v27's evidenceStatus
             and v33's evidenceProves, for the same reason: absent is a
             different answer from "no merge has run yet." */
          for (const key of Object.keys(st.byVisit)) {
            const responses = st.byVisit[key]?.responses;
            if (!responses) continue;
            for (const checkId of Object.keys(responses)) {
              const r = responses[checkId] as Partial<Response>;
              if (r.combinedComment === undefined) r.combinedComment = "";
              if (r.combinedCommentAt === undefined) r.combinedCommentAt = null;
            }
          }
        }
        if (from < 35 && st.byVisit) {
          /* ROOT CAUSES AND MITIGATING ACTIONS MOVE OFF THE ASSET SYSTEM AND
             ONTO THE HAZARD THEY ACTUALLY BELONG TO. Sarel: "dont rate the
             hazard, rate the asset system severity and likelihood... capture
             root causes and mitigating actions for the hazard" — a system's
             rootCauses/actions used to be one shared pool across every
             hazardous event it carried; now each event keeps its own.
             UNAMBIGUOUS CASE: a system with exactly one event — its whole old
             pool clearly belongs to that one hazard, so it moves there
             automatically. ANY OTHER CASE (zero events, or more than one):
             there is no safe way to guess which event an old cause or action
             belonged to, so nothing is discarded and nothing is guessed —
             the old pool waits in unassignedRootCauses/unassignedActions
             until a person files each entry onto the right hazard (see
             assignUnassignedRootCause/assignUnassignedAction in this file).
             Same reasoning throughout this app: absent is honest, a wrong
             guess is not. */
          interface LegacySystem {
            events?: PossibleEvent[];
            rootCauses?: RootCauseNote[];
            actions?: MitigationAction[];
            unassignedRootCauses?: RootCauseNote[];
            unassignedActions?: MitigationAction[];
          }
          for (const key of Object.keys(st.byVisit)) {
            const systems = st.byVisit[key]?.systems as
              | Record<string, LegacySystem>
              | undefined;
            if (!systems) continue;
            for (const sk of Object.keys(systems)) {
              const sys = systems[sk];
              const legacyCauses = sys.rootCauses ?? [];
              const legacyActions = sys.actions ?? [];
              sys.events = (sys.events ?? []).map((e) => ({
                ...e,
                rootCauses: e.rootCauses ?? [],
                actions: e.actions ?? [],
              }));
              if (legacyCauses.length || legacyActions.length) {
                if (sys.events.length === 1) {
                  sys.events[0].rootCauses = [...sys.events[0].rootCauses!, ...legacyCauses];
                  sys.events[0].actions = [...sys.events[0].actions!, ...legacyActions];
                } else {
                  if (legacyCauses.length) sys.unassignedRootCauses = legacyCauses;
                  if (legacyActions.length) sys.unassignedActions = legacyActions;
                }
              }
              delete sys.rootCauses;
              delete sys.actions;
            }
          }
        }
        if (from < 36) {
          /* seeded (PossibleEvent, RootCauseNote, MitigationAction,
             SystemAssessment) and SystemAssessment.directionOfRisk, for the
             FAOR hazard-mapping spreadsheet import. Both are purely additive
             and nothing already on a tablet needs converting: absent already
             means exactly what it should — field-captured, no direction-of-
             risk note on file — so there is nothing here to migrate, only a
             version number to carry forward in case a later migration ever
             needs to tell "before this existed" apart from "after." */
        }
        if (from < 38) {
          /* disciplineFilterByEntity (the shared Capture/Review/Field/HIRA
             discipline filter) is new and purely additive, same shape as
             the `from < 36` note just above — a tablet that predates it
             simply has none, and the default `{}` from the store's own
             initial state already means exactly that: nothing picked yet. */
        }
        if (from < 37 && !st.auditDateOverrides) {
          /* auditDateOverrides — Sarel: "build an option where a user can
             edit the audit dates." A tablet that predates this simply has
             none, same backfill shape as customVisits: absent-means-none is
             honest here, not a gap to guess at. */
          st.auditDateOverrides = {};
        }
        if (from < 39 && Array.isArray(st.findings)) {
          /* Finding.attachments is new and required, same backfill shape as
             SafetyFinding's own attachments field got when that one was
             added: every finding that predates this simply never had any
             evidence of its own (whatever it carries today still reads
             through checkId, exactly as before), so an empty array is the
             honest value, not a gap to guess at. */
          st.findings = st.findings.map((f) => ({
            ...f,
            attachments: f.attachments ?? [],
          }));
        }
        if (from < 40 && Array.isArray(st.findings)) {
          /* Review risk-fields addendum — see docs/capture-review/
             review-risk-fields-discovery.md. Both new multi-selects
             backfill to an empty array, same reasoning as attachments'
             own v39 migration just above: a finding captured before this
             existed has not had either question asked of it yet, and an
             empty array is the honest read, not a gap to guess at.
             `rootCauseNote` and `rootCauseConfirmed` are left genuinely
             absent (undefined) rather than "" / false — both are already
             optional and every reader treats absent as "nothing written
             yet" / "not confirmed", so writing an explicit empty value here
             would say nothing an absent field does not already say. */
          st.findings = st.findings.map((f) => ({
            ...f,
            rootCauseCategories: f.rootCauseCategories ?? [],
            impactAreas: f.impactAreas ?? [],
          }));
        }
        if (from < 41 && Array.isArray(st.evidenceItems)) {
          /* Review table v2 — see docs/capture-review/
             review-table-v2-discovery.md §4. `analysisAt`/`analysisNote` are
             new and required, same backfill shape as the v40 migration just
             above: an item logged before "Analysis" existed simply has not
             been through that step, and null/"" is the honest read, not a
             gap to guess at. `discipline`/`system` need no backfill — both
             are optional and absent already means "not scoped to one",
             exactly the reading a pre-existing item should have. */
          st.evidenceItems = st.evidenceItems.map((e) => ({
            ...e,
            analysisAt: e.analysisAt ?? null,
            analysisNote: e.analysisNote ?? "",
          }));
        }
        if (from < 42 && Array.isArray(st.evidenceItems)) {
          /* Evidence review — see docs/capture-review/
             evidence-review-discovery.md §2. `insufficientAt`/
             `insufficientReason` are new and required, same backfill shape
             as the v41 migration just above: an item logged before
             "insufficient" existed simply has never been through that
             step, and null/"" is the honest read, not a gap to guess at.
             `complianceRating` needs no backfill — it is optional and
             absent already means "not rated," exactly the reading a
             pre-existing item should have. */
          st.evidenceItems = st.evidenceItems.map((e) => ({
            ...e,
            insufficientAt: e.insufficientAt ?? null,
            insufficientReason: e.insufficientReason ?? "",
          }));
        }
        if (from < 43) {
          /* Finding.timeline (Review table v2's new "Timeline" column) is
             new and purely additive, same reasoning as disciplineFilterByEntity's
             own `from < 38` note above: a finding that predates this simply
             has not been assigned one yet, and the field's own absent-means-
             "not yet assigned" reading already says that honestly — nothing
             here to migrate, only a version number to carry forward. */
        }
        if (from < 44) {
          /* Finding.actionPlan (the airport's own action & improvement
             plan, Sarel: "add an option to add action and improvement
             plan for any row in the root cause table") is new and purely
             additive, same reasoning as Finding.timeline just above — a
             finding raised before this existed simply has no plan written
             yet, and absent already reads honestly as "nothing written",
             never as "no action needed". Nothing to migrate, only a
             version number to carry forward. */
        }
        return st;
      },
      partialize: (s: State) => ({
        role: s.role,
        auditor: s.auditor,
        dictation: s.dictation,
        entity: s.entity,
        visit: s.visit,
        disciplineFilterByEntity: s.disciplineFilterByEntity,
        byVisit: s.byVisit,
        customVisits: s.customVisits,
        auditDateOverrides: s.auditDateOverrides,
        findings: s.findings,
        hazards: s.hazards,
        syncRuns: s.syncRuns,
        safetyFindings: s.safetyFindings,
        interviewDays: s.interviewDays,
        siteDays: s.siteDays,
        evidenceItems: s.evidenceItems,
        ppeChecks: s.ppeChecks,
        siteAccessLogs: s.siteAccessLogs,
        toolboxTalks: s.toolboxTalks,
        incidentReports: s.incidentReports,
        photoLibrary: s.photoLibrary,
        attendanceRegisters: s.attendanceRegisters,
        contacts: s.contacts,
        lastSavedAt: s.lastSavedAt,
        pendingLabelFixes: s.pendingLabelFixes,
        checkChannels: s.checkChannels,
        howToAsk: s.howToAsk,
        photoTargets: s.photoTargets,
      }),
    }
  )
);

/* hydration flag so SSR and client agree before local data loads */
if (typeof window !== "undefined") {
  const unsub = useStore.persist.onFinishHydration(() => {
    useStore.setState({ hydrated: true });
    unsub();
  });
  if (useStore.persist.hasHydrated()) useStore.setState({ hydrated: true });
}

/* ---------- scoped hooks ----------

   Screens read through these rather than reaching into `byVisit`, so switching
   entity or visit re-renders everything consistently and no screen can forget
   which audit it is showing. Each returns a reference that is stable while the
   underlying slice is unchanged — a selector building a fresh object every call
   would loop. */

export const useEntityCode = () => useStore((s) => s.entity);
/** The discipline filter shared across Capture, Review, Field and HIRA for
 *  the entity currently in view — see disciplineFilterByEntity's own note
 *  on State. "" means no discipline picked. A thin selector, same shape as
 *  useEntityCode just above; the setter is reached directly off useStore
 *  the same way setEntity already is at every one of its call sites. */
export const useDisciplineFilter = (): string => {
  const entity = useStore((s) => s.entity);
  return useStore((s) => s.disciplineFilterByEntity[entity] ?? "");
};
/** Null while this device's own storage is working; a sentence for the
 *  banner the moment a write to it fails. See idbStorage.setItem. */
export const usePersistError = () => useStore((s) => s.persistError);

export type FieldSaveStatus = "saving" | "saved" | "failed";

/** PRIORITY 2 (review redesign) — Review's own saving/saved/failed
 *  indicator for an inline edit, built on the two signals every write
 *  already produces (lastSavedAt/persistError) rather than a second,
 *  parallel per-field "saved" flag nothing else maintains.
 *
 *  `editedAt` is the CALLER's own record of when it last wrote the field
 *  this status describes — null means "nothing edited yet, say nothing."
 *  `persistError` is global (one combined write per change, same as the
 *  banner this mirrors), so a failure after `editedAt` means THIS edit's
 *  own write is the one that did not reach storage — not a per-field
 *  signal invented on top of a single combined blob. */
export function useFieldSaveStatus(editedAt: number | null): FieldSaveStatus | null {
  const lastSavedAt = useStore((s) => s.lastSavedAt);
  const persistError = useStore((s) => s.persistError);
  if (editedAt === null) return null;
  if (lastSavedAt !== null && lastSavedAt >= editedAt) return persistError ? "failed" : "saved";
  return persistError ? "failed" : "saving";
}
/** Whether the browser's live dictation engine may run while a note records.
 *  Off by default — see the `dictation` field on State for why. */
export const useDictationEnabled = () => useStore((s) => s.dictation);
export const useVisitId = () => useStore((s) => s.visit);
export const useEntity = () => entityOf(useStore((s) => s.entity));

/** Visits for the entity in view — programme seeds plus created audits. */
export function useVisits(entityCode?: string): ProgrammeVisit[] {
  const custom = useStore((s) => s.customVisits);
  const current = useStore((s) => s.entity);
  const overrides = useStore((s) => s.auditDateOverrides);
  const code = entityCode ?? current;
  return useMemo(
    () => mergeVisits(custom, code).map((v) => withDateOverride(v, code, overrides)),
    [custom, code, overrides]
  );
}

/** Every audit across every entity that either exists in the programme, was
 *  created here, or holds captured data. */
export function useAllAudits(): { entity: string; visit: ProgrammeVisit }[] {
  const custom = useStore((s) => s.customVisits);
  const byVisit = useStore((s) => s.byVisit);
  const overrides = useStore((s) => s.auditDateOverrides);
  return useMemo(() => {
    const seen = new Set<string>();
    const out: { entity: string; visit: ProgrammeVisit }[] = [];
    const push = (entityCode: string, v: ProgrammeVisit) => {
      const k = scopeKey(entityCode, v.id);
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ entity: entityCode, visit: withDateOverride(v, entityCode, overrides) });
    };
    for (const v of [...PROGRAMME_VISITS, ...custom]) push(v.entity, v);
    /* A scope holding data but no visit definition would otherwise be
       unreachable — data you captured that the programme has forgotten. */
    for (const key of Object.keys(byVisit)) {
      const [e, id] = key.split("/");
      if (!e || !id || seen.has(key)) continue;
      push(e, { id, label: visitLabelFor(id), entity: e, state: "done", note: "captured here" });
    }
    return out.sort(
      (a, b) => a.entity.localeCompare(b.entity) || a.visit.id.localeCompare(b.visit.id)
    );
  }, [custom, byVisit, overrides]);
}

export const useVisitData = () =>
  useStore((s) => s.byVisit[scopeKey(s.entity, s.visit)] ?? EMPTY_VISIT);

export const useResponses = () => useVisitData().responses;
export const useVerifications = () => useVisitData().verifications;
export const useCaptures = () => useVisitData().captures;
export const useFeedback = () => useVisitData().feedback ?? EMPTY_FEEDBACK;
/** Things seen on the walk at the entity and visit in view. NOT part of the
 *  324 — see AdHocItem, and every count that touches these. */
export const useAdhoc = () => useVisitData().adhoc ?? EMPTY_ADHOC;

/** Every asset-system assessment at the entity and visit in view, keyed by
 *  `${discipline}|${system}`. Absent reads as none assessed. */
export const useSystems = () => useVisitData().systems ?? EMPTY_SYSTEMS;

const EMPTY_FEEDBACK: Record<string, FeedbackNote[]> = Object.freeze({});
const EMPTY_ADHOC: AdHocItem[] = Object.freeze([]) as unknown as AdHocItem[];
const EMPTY_SYSTEMS: Record<string, SystemAssessment> = Object.freeze({});

/** Findings raised on the visit currently in view. */
export function useVisitFindings(): Finding[] {
  const all = useStore((s) => s.findings);
  const entity = useStore((s) => s.entity);
  const visit = useStore((s) => s.visit);
  return useMemo(
    () => all.filter((f) => f.entity === entity && f.originVisit === visit && !f.deletedAt && f.findingType !== "compliant"),
    [all, entity, visit]
  );
}

/** COMPLIANT notes at the entity and visit in view (Sarel, 30 Nov 2026): audit
 *  check notes that are fine — kept for the team, shown only under Triage →
 *  Compliant, never counted as findings and never in a report or sync. Every
 *  other findings hook leaves them out so nothing else had to change. */
export function useCompliantFindings(): Finding[] {
  const all = useStore((s) => s.findings);
  const entity = useStore((s) => s.entity);
  const visit = useStore((s) => s.visit);
  return useMemo(
    () => all.filter((f) => f.entity === entity && f.originVisit === visit && !f.deletedAt && f.findingType === "compliant"),
    [all, entity, visit]
  );
}

/** Findings flagged as deleted at the entity in view, newest first. Kept so a
 *  mistaken delete can be restored; shown nowhere else. */
export function useDeletedFindings(): Finding[] {
  const all = useStore((s) => s.findings);
  const entity = useStore((s) => s.entity);
  return useMemo(
    /* Not the originals that triage folded into a combined row: they are
       soft-deleted so the merge can be undone, but nobody deleted them, and
       "Deleted 1" after a merge read as if something had been lost. */
    () => all.filter((f) => f.entity === entity && f.deletedAt && !f.mergedInto).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    [all, entity]
  );
}

/** Every finding ever raised at the entity in view, across all visits. */
export function useEntityFindings(): Finding[] {
  const all = useStore((s) => s.findings);
  const entity = useStore((s) => s.entity);
  return useMemo(() => all.filter((f) => f.entity === entity && !f.deletedAt && f.findingType !== "compliant"), [all, entity]);
}

/** Every sync run ever recorded at the entity in view, across all visits,
 *  newest first — see SyncRun in types.ts. Entity only, not visit: a sync
 *  written against an earlier visit is still part of this airport's own
 *  history of what actually reached the portal. */
export function useEntitySyncRuns(): SyncRun[] {
  const all = useStore((s) => s.syncRuns);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((r) => r.entity === entity).sort((a, b) => b.at - a.at),
    [all, entity]
  );
}

/** Photographs at the entity in view that the portal has the bytes of but
 *  not the columns — see PendingLabelFix in types.ts and SyncPanel.tsx's
 *  "Finish labelling" action. Entity only, not visit, same reasoning as
 *  useEntitySyncRuns: a photo stuck this way from an earlier visit is still
 *  this airport's problem until somebody retries the write. */
export function useEntityPendingLabelFixes(): PendingLabelFix[] {
  const all = useStore((s) => s.pendingLabelFixes);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((p) => p.entity === entity).sort((a, b) => b.recordedAt - a.recordedAt),
    [all, entity]
  );
}

/** Immediate Safety Findings raised at the entity in view, newest first.
 *
 *  Scoped by ENTITY ONLY, deliberately — unlike findings and hazards, which are
 *  also scoped by visit. An ISF that was raised on a previous visit and never
 *  closed is precisely what the team walking back into that airport needs to
 *  see, and filtering it out by visit would hide the one record whose whole
 *  purpose is that somebody could get hurt. */
export function useSafetyFindings(): SafetyFinding[] {
  const all = useStore((s) => s.safetyFindings);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((f) => f.entity === entity).sort((a, b) => b.raisedAt - a.raisedAt),
    [all, entity]
  );
}

/** Interviews held at the entity in view, newest first.
 *
 *  Scoped by ENTITY ONLY, like the safety findings and unlike findings and
 *  hazards. Two reasons, and the second is the one that earns it. An interview
 *  is expensive to arrange — it needs somebody's time, an escort, and often a
 *  second visit to the same building — so the team arriving in March should be
 *  able to see that the Facilities Manager already answered this in September
 *  rather than asking him again. And a statement does not expire: what the
 *  maintenance planner said about the inspection round last visit is still the
 *  thing to put to him this one, either to confirm or to contradict. */
/** Interview days at the entity in view, most recent date first.
 *
 *  Scoped by ENTITY ONLY, exactly as site attendance is, and for the same
 *  reason: who has already been interviewed at this airport is what the next
 *  team needs to know, not which visit asked. Sorted by the DATE STRING —
 *  `YYYY-MM-DD` sorts correctly as text — so a day opened late the following
 *  morning still belongs where its date puts it. */
export function useInterviewDays(): InterviewDay[] {
  const all = useStore((s) => s.interviewDays);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () =>
      all
        .filter((d) => d.entity === entity)
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [all, entity]
  );
}

/** Site days at the entity in view, most recent date first.
 *
 *  Scoped by ENTITY ONLY, like the safety findings and the interviews. The
 *  question this register answers is "who was on site at this airport, that
 *  day" — asked months later, by somebody who does not know or care which audit
 *  the day belonged to, and usually because a finding raised on that date is
 *  being argued about.
 *
 *  Sorted by the DATE STRING, not by openedAt. `YYYY-MM-DD` sorts correctly as
 *  text, and it is the day being ordered rather than the moment somebody
 *  happened to open the record — a day opened late on the following morning
 *  still belongs where its date puts it. */
export function useSiteDays(): SiteDay[] {
  const all = useStore((s) => s.siteDays);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () =>
      all
        .filter((d) => d.entity === entity)
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [all, entity]
  );
}

/** The evidence log at the entity in view, outstanding items first.
 *
 *  Scoped by ENTITY, like the other three project-evidence registers, and for a
 *  reason of its own: a document requested during the September visit and sent
 *  in November is the same debt. Scoped by visit, the November team would see
 *  nothing owed and would ask for it again.
 *
 *  ORDERED BY WHAT IS STILL OWED, not by when it was logged. Outstanding items
 *  first, then originals TPJV is still holding, then everything closed. The
 *  only two sections anybody acts on are the first two, and a log ordered by
 *  time buries four unsent documents under thirty that arrived. */
export function useEvidenceItems(): EvidenceItem[] {
  const all = useStore((s) => s.evidenceItems);
  const entity = useStore((s) => s.entity);
  return useMemo(() => {
    const mine = all.filter((e) => e.entity === entity);
    const rank = (e: EvidenceItem) =>
      isOutstanding(e) ? 0 : isHeldOriginal(e) ? 1 : 2;
    return [...mine].sort(
      (a, b) => rank(a) - rank(b) || b.createdAt - a.createdAt
    );
  }, [all, entity]);
}

/** PPE checks at the entity in view, most recently opened first. */
export function usePpeChecks(): PpeCheck[] {
  const all = useStore((s) => s.ppeChecks);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((c) => c.entity === entity).sort((a, b) => b.openedAt - a.openedAt),
    [all, entity]
  );
}

/** Site access logs at the entity in view, most recently opened first. */
export function useSiteAccessLogs(): SiteAccessLog[] {
  const all = useStore((s) => s.siteAccessLogs);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((l) => l.entity === entity).sort((a, b) => b.openedAt - a.openedAt),
    [all, entity]
  );
}

/** Toolbox talks at the entity in view, most recently opened first. */
export function useToolboxTalks(): ToolboxTalk[] {
  const all = useStore((s) => s.toolboxTalks);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((t) => t.entity === entity).sort((a, b) => b.openedAt - a.openedAt),
    [all, entity]
  );
}

/** Attendance registers at the entity in view, most recently opened first —
 *  same shape as useToolboxTalks, one register per occasion rather than
 *  one per day. */
export function useAttendanceRegisters(): AttendanceRegister[] {
  const all = useStore((s) => s.attendanceRegisters);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((r) => r.entity === entity).sort((a, b) => b.openedAt - a.openedAt),
    [all, entity]
  );
}

/** Incident / near-miss reports at the entity in view, newest first. */
export function useIncidentReports(): IncidentReport[] {
  const all = useStore((s) => s.incidentReports);
  const entity = useStore((s) => s.entity);
  return useMemo(
    () => all.filter((r) => r.entity === entity).sort((a, b) => b.createdAt - a.createdAt),
    [all, entity]
  );
}

/** The whole people directory, newest first. Not scoped by entity or visit —
 *  see the note on Contact in types.ts — the /people screen does its own
 *  filtering by site, same as every other register screen filters in the
 *  component rather than in the hook. */
export function useContacts(): Contact[] {
  const all = useStore((s) => s.contacts);
  return useMemo(() => [...all].sort((a, b) => b.createdAt - a.createdAt), [all]);
}

/** Hazards raised at the entity and visit in view. Scoped the same way
 *  findings are, for the same reason. */
export function useVisitHazards(): Hazard[] {
  const all = useStore((s) => s.hazards);
  const entity = useStore((s) => s.entity);
  const visit = useStore((s) => s.visit);
  return useMemo(
    () => all.filter((h) => h.entity === entity && h.originVisit === visit),
    [all, entity, visit]
  );
}

/** Attendance registers opened at the entity and visit in view. Scoped the
 *  same way findings and hazards are, for the same reason — a register
 *  opened on a different visit to the same airport is not this visit's to
 *  sync or report on. */
export function useVisitAttendanceRegisters(): AttendanceRegister[] {
  const all = useStore((s) => s.attendanceRegisters);
  const entity = useStore((s) => s.entity);
  const visit = useStore((s) => s.visit);
  return useMemo(
    () => all.filter((r) => r.entity === entity && r.originVisit === visit),
    [all, entity, visit]
  );
}

/* ---------- derived selectors ---------- */


export interface PortfolioRow {
  code: string;
  /** Every visit this entity has anything captured against. */
  visits: string[];
  checks: number;
  captured: number;
  nc: number;
  findings: number;
  prior: number;
}

/** The portfolio view is the one place that legitimately reads ACROSS scopes.
 *  It goes through this selector rather than reaching into byVisit from a
 *  screen, so the rule that screens read in scope stays a rule with exactly one
 *  named exception instead of a convention with a hole in it. */
export function usePortfolio(): PortfolioRow[] {
  const byVisit = useStore((s) => s.byVisit);
  const findings = useStore((s) => s.findings);
  return useMemo(
    () =>
      ENTITIES.map((e) => {
        const scopes = Object.entries(byVisit).filter(([k]) => k.startsWith(`${e.code}/`));
        const seen = new Set<string>();
        let nc = 0;
        for (const [, d] of scopes) {
          for (const [id, r] of Object.entries(d.responses)) {
            if (r.captured) seen.add(id);
            if (r.compliance === "NC") nc++;
          }
        }
        return {
          code: e.code,
          visits: scopes.map(([k]) => k.split("/")[1]).sort(),
          checks: checksAt(e.code).length,
          captured: seen.size,
          nc,
          findings: findings.filter((f) => f.entity === e.code && !f.deletedAt).length,
          prior: priorFindingsAt(e.code).length,
        };
      }),
    [byVisit, findings]
  );
}

/** Every audit that holds work, and how far it has got.
 *
 *  The SECOND — and last — selector that reads across scopes, and it exists for
 *  the same reason usePortfolio does: a screen that needs this must not reach
 *  into byVisit itself, or the rule that screens read in scope becomes a
 *  convention with a hole in it.
 *
 *  It is not usePortfolio with different columns. That one rolls up per ENTITY,
 *  deliberately, because the network view compares sites. This one is per
 *  ENTITY AND VISIT, because an audit is a site ON a visit — King Shaka's March
 *  and September work rolled into one row would report a visit as further along
 *  than it is, which is the single thing an orientation screen must not do.
 *
 *  `checks` is this site's checklist — 324, 319 or 200 — never the register,
 *  and `complete` is the store's own derived flag, so a check needing both a
 *  document review and the asset seen counts only once both halves are done. */
export interface AuditProgress {
  entity: string;
  visit: string;
  checks: number;
  complete: number;
  findings: number;
  hazards: number;
  /** Photographs and voice notes attached to answers, plus the capture tray. */
  media: number;
  /** The most recent thing anybody did in this audit, or 0 for one that exists
   *  in the programme and has never been opened. */
  lastActivityAt: number;
}

export function useAuditProgress(): AuditProgress[] {
  const byVisit = useStore((s) => s.byVisit);
  const findings = useStore((s) => s.findings);
  const hazards = useStore((s) => s.hazards);
  return useMemo(() => {
    const rows = new Map<string, AuditProgress>();
    const row = (entityCode: string, visitId: string): AuditProgress => {
      const k = scopeKey(entityCode, visitId);
      let r = rows.get(k);
      if (!r) {
        r = {
          entity: entityCode,
          visit: visitId,
          checks: checksAt(entityCode).length,
          complete: 0,
          findings: 0,
          hazards: 0,
          media: 0,
          lastActivityAt: 0,
        };
        rows.set(k, r);
      }
      return r;
    };
    const touch = (r: AuditProgress, at: number | null | undefined) => {
      if (at && at > r.lastActivityAt) r.lastActivityAt = at;
    };

    for (const [key, d] of Object.entries(byVisit)) {
      const [entityCode, visitId] = key.split("/");
      if (!entityCode || !visitId) continue;
      const r = row(entityCode, visitId);
      for (const resp of Object.values(d.responses)) {
        if (resp.captured) r.complete++;
        r.media += resp.attachments.length;
        touch(r, resp.updatedAt);
        touch(r, resp.capturedAt);
        touch(r, resp.deskDoneAt);
        touch(r, resp.fieldDoneAt);
      }
      for (const v of Object.values(d.verifications)) {
        touch(r, v.updatedAt);
        touch(r, v.verifiedAt);
      }
      for (const c of d.captures) {
        r.media++;
        touch(r, c.createdAt);
      }
    }
    for (const f of findings) {
      if (f.deletedAt) continue;
      const r = row(f.entity, f.originVisit);
      r.findings++;
      touch(r, f.updatedAt);
      touch(r, f.createdAt);
    }
    for (const h of hazards) {
      const r = row(h.entity, h.originVisit);
      r.hazards++;
      touch(r, h.updatedAt);
      touch(r, h.createdAt);
    }
    return [...rows.values()].sort(
      (a, b) =>
        b.lastActivityAt - a.lastActivityAt ||
        a.entity.localeCompare(b.entity) ||
        a.visit.localeCompare(b.visit)
    );
  }, [byVisit, findings, hazards]);
}

/** Hooks, so a screen cannot forget to pass the entity. */
export function useChecks(): Check[] {
  return checksAt(useStore((s) => s.entity));
}
export function usePriorRatings(): PriorRating[] {
  const entityCode = useStore((s) => s.entity);
  return useMemo(() => priorRatingsAt(entityCode), [entityCode]);
}
export function usePriorFindings(): PriorFinding[] {
  const entityCode = useStore((s) => s.entity);
  return useMemo(() => priorFindingsAt(entityCode), [entityCode]);
}
