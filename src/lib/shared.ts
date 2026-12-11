"use client";

/** The shared audit record, from the device's side.
 *
 *  Squawk stays local-first. Everything is captured into this device's
 *  IndexedDB first and always, and this file only ever moves copies: it pushes
 *  what this device knows and pulls what it does not. A deployment with no
 *  shared record configured, a device with no passphrase entered, an apron with
 *  no signal — in every one of those the app is exactly what it was before, and
 *  the file-based merge is still there.
 *
 *  THE MERGE RULES ARE NOT REIMPLEMENTED HERE. Rows pulled from the record are
 *  shaped into a bundle and handed to the same src/lib/merge.ts the export sheet
 *  uses, so evidence is unioned rather than overwritten, progress logs stay
 *  append-only, and a record both devices changed resolves the same way whether
 *  it arrived over the wire or on a memory stick. One set of rules, tested once,
 *  in one place.
 *
 *  THE PASSPHRASE IS NOT IN THE AUDIT STORE. It lives in localStorage, on its
 *  own, deliberately outside the zustand store that gets persisted and
 *  exported — because a capture bundle is a file auditors email to each other,
 *  and a credential that rides along inside one is a credential that has left
 *  the building. */

import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { scopeKey, useStore } from "./store";
import type { Bundle } from "./merge";
import { BUNDLE_KIND, BUNDLE_VERSION } from "./merge";
import { batchRows, nextPushWatermark, type ConfirmedRow } from "./syncWatermark";
import type {
  AdHocItem,
  Attachment,
  AttendanceRegister,
  Capture,
  EvidenceItem,
  FeedbackNote,
  Finding,
  Hazard,
  IncidentReport,
  InterviewDay,
  PpeCheck,
  Response,
  SafetyFinding,
  SiteAccessLog,
  SiteDay,
  SystemAssessment,
  ToolboxTalk,
  Verification,
} from "./types";

/** Where the team passphrase lives on a device. Exported so the one other
 *  place that needs it — fetching the record copy of a photograph, in
 *  recordimage.ts — reads the SAME key rather than repeating the literal. Two
 *  spellings of this string is a device that is joined for syncing and not
 *  joined for photographs. */
export const PASS_KEY = "squawk-team-passphrase";
/* Whether this deployment HAS a shared record, remembered across launches.
 *
 *  Without this an offline device says "no shared record on this deployment",
 *  because the probe that asks cannot get an answer with no network — which is
 *  both wrong and the worst possible wrong: it tells an auditor in a basement
 *  that their team is not sharing an audit at all, when in fact their work is
 *  queued and fine. Remembered, the same device says "waiting for signal". */
const AVAIL_KEY = "squawk-shared-available";
const cursorKey = (entity: string, visit: string) => `squawk-cursor:${entity}/${visit}`;
const pushedKey = (entity: string, visit: string) => `squawk-pushed:${entity}/${visit}`;
/** The server time of the newest "reset" row this device has already acted
 *  on, for this entity/visit. Anything pulled with a server_at at or before
 *  this boundary is void — captured before the team started again — and is
 *  neither applied nor allowed to re-arm a reset this device has already
 *  run. Kept as its own key, never inside the cursor: the cursor says what
 *  this device has SEEN, this says what it has SEEN AND ACTED ON, and a
 *  reset row seen but not yet acted on (a sync that crashed between the two)
 *  must still wipe the device on the very next try. */
const resetBoundaryKey = (entity: string, visit: string) => `squawk-reset-boundary:${entity}/${visit}`;
/** Has this device already run the one-time push-watermark rewind for
 *  RESYNC_VERSION, for this entity/visit?
 *
 *  The watermark below only ever advances to the latest `updated_at` among
 *  rows that were ACTUALLY in a push batch. Before 14 October 2026 "system"
 *  (Asset Assurance ratings) was not a push-able row kind at all, so a
 *  device that rated a system and then pushed OTHER, later-timestamped
 *  rows advanced its watermark past that rating's own timestamp — and once
 *  past it, rowsToPush's `at > since` gate excludes it forever, even after
 *  the kind existed. Sarel saw this as a rating that still would not reach
 *  his other browser after the fix had already shipped. Bump
 *  RESYNC_VERSION to force every device to rewind its watermark to 0 once
 *  and resend its full backlog — safe, because the server only ever
 *  accepts a row if it is newer than what it already has (squawk_push's
 *  `where excluded.updated_at > t.updated_at`), so re-sending unchanged
 *  rows is a no-op.
 *
 *  BUMPED AGAIN 16 October 2026, same reasoning, a different road there:
 *  before nextPushWatermark existed (syncWatermark.ts), sync() advanced the
 *  watermark to cover every record it SENT on a bare 200 OK, never checking
 *  the record store actually confirmed holding it. A device that pushed a
 *  large batch where only some records were confirmed had its watermark
 *  advance past the unconfirmed ones anyway — exactly the asset-system
 *  import that prompted that fix, stuck at 2 of 48 systems confirmed. That
 *  fix stops it happening again; it does not repair a watermark a device
 *  had already advanced wrongly before the fix shipped. Bumping here, same
 *  as before, rewinds every device once so the backlog it's been silently
 *  failing to resend finally goes out. */
const pushResyncKey = (entity: string, visit: string) => `squawk-push-resync:${entity}/${visit}`;
const RESYNC_VERSION = "2026-10-16a";

/** Rows are what travels: one per record, with the device clock that stamped it. */
export interface SharedRow {
  /* `kind` is a bare text column in Postgres with no CHECK constraint (see
     supabase/0001_shared_record.sql), deliberately — adding a record type must
     not need a schema migration run by hand on a live audit. "reset" is not a
     captured record at all — see pushReset below — but travels the same way
     because it needs the same thing every other row already has: a server
     clock nobody's device clock can fake, and a cursor every device already
     polls. */
  kind:
    | "response"
    | "verification"
    | "finding"
    | "hazard"
    | "feedback"
    | "capture"
    | "adhoc"
    | "reset"
    | "auditMeta" // an audit's own label, dates and note — see rowsToPush
    | "safetyFinding"
    | "interviewDay"
    | "siteDay"
    | "evidenceItem"
    | "ppeCheck"
    | "siteAccessLog"
    | "toolboxTalk"
    | "incidentReport"
    | "attendanceRegister"
    | "system";
  id: string;
  updated_at: number;
  payload: unknown;
  server_at?: string;
}

const local = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      /* A private window, or storage refused. Sync is simply off; nothing else
         about the app changes. */
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore — the next sync re-pulls from the beginning, which is correct
         and merely slower. */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

const when = (r: { updatedAt?: number } | undefined) => r?.updatedAt ?? 0;

/** What this device holds for the audit in view, as rows.
 *
 *  `since` keeps a sync proportional to what changed rather than to how much
 *  has been captured — a device three days into an audit should not re-send
 *  three days of work every thirty seconds. Records with no updatedAt at all
 *  (captured before the field existed, back-filled to 0 by the migration) go on
 *  the first sync and then stop. */
export function rowsToPush(since: number): SharedRow[] {
  const s = useStore.getState();
  const d = s.visitData();
  /* BY ENTITY ONLY — NOT originVisit. A finding raised in an earlier visit and
     carried forward is worked on again here: a root cause added, a mitigation
     action logged, closure verified. Those are real edits with a real
     updatedAt, made through this exact visit's screens (FindingDetail,
     SystemTreatment). Scoping the push to originVisit === s.visit silently
     dropped every one of them — the record changed on this device and never
     left it, which is what Sarel saw as "not syncing between devices". The
     entity is still the right boundary: it is what keeps one airport's rows
     out of another's pull. */
  const mine = (r: { entity: string }) => r.entity === s.entity;
  const rows: SharedRow[] = [];

  const add = (kind: SharedRow["kind"], id: string, at: number, payload: unknown) => {
    if (at > since) rows.push({ kind, id, updated_at: at, payload });
  };

  /* THE AUDIT'S OWN NAME. A label or dates edited with the pencil on the
     Audits screen lived only on the device that edited it: Sarel renamed the
     2025-09 audit "KSIA - NOV 2026" and Ashish's list still said "Sep 2025,
     not audited", so he never opened it (11 Dec 2026). It rides with the audit
     it names and is applied on the other side only if newer. */
  const meta = s.auditDateOverrides?.[scopeKey(s.entity, s.visit)];
  if (meta) add("auditMeta", "meta", meta.updatedAt, meta);

  for (const [checkId, r] of Object.entries(d.responses)) add("response", checkId, when(r), r);
  for (const [pf, v] of Object.entries(d.verifications)) add("verification", pf, when(v), v);
  /* ASSET-SYSTEM RATINGS — found missing 14 October 2026, after two devices
     on the same passphrase showed different bands for the same asset system:
     Sarel's Accessibility & Signage rating never left the device he rated it
     on. This file pushed every captured record except this one; SystemAssessment
     (the Asset Assurance screen) simply had no row kind of its own, so it only
     ever travelled through "Share my captures"/"Merge a file" (see TeamMerge.tsx),
     never through the shared record both devices were already joined to. */
  for (const [key, sys] of Object.entries(d.systems ?? {})) add("system", key, when(sys), sys);
  for (const f of s.findings.filter(mine)) add("finding", f.id, when(f), f);
  for (const h of s.hazards.filter(mine)) add("hazard", h.id, when(h), h);
  /* HIRA aside, every Tier 1 form — flat across the entity like findings and
     hazards, same reasoning: an ISF raised last visit and reopened now, or
     an evidence item still outstanding, has to travel too. */
  for (const x of s.safetyFindings.filter(mine)) add("safetyFinding", x.id, when(x), x);
  for (const x of s.interviewDays.filter(mine)) add("interviewDay", x.id, when(x), x);
  for (const x of s.siteDays.filter(mine)) add("siteDay", x.id, when(x), x);
  for (const x of s.evidenceItems.filter(mine)) add("evidenceItem", x.id, when(x), x);
  for (const x of s.ppeChecks.filter(mine)) add("ppeCheck", x.id, when(x), x);
  for (const x of s.siteAccessLogs.filter(mine)) add("siteAccessLog", x.id, when(x), x);
  for (const x of s.toolboxTalks.filter(mine)) add("toolboxTalk", x.id, when(x), x);
  for (const x of s.incidentReports.filter(mine)) add("incidentReport", x.id, when(x), x);
  for (const x of s.attendanceRegisters.filter(mine)) add("attendanceRegister", x.id, when(x), x);
  /* Captures and feedback carry no updatedAt of their own — they are
     append-only and their identity is their id, so the newest thing in the list
     is the list's clock. */
  for (const c of d.captures ?? []) add("capture", c.id, c.createdAt ?? 0, c);
  /* Things seen on the walk sync like anything else. They are the one record
     type nobody can re-derive: a register check missed on one device is still
     on the list, an unshared observation is simply gone. */
  for (const a of d.adhoc ?? []) add("adhoc", a.id, when(a), a);
  for (const [checkId, notes] of Object.entries(d.feedback ?? {})) {
    const at = notes.reduce((n, x) => Math.max(n, x.createdAt ?? 0), 0);
    add("feedback", checkId, at, notes);
  }
  return rows;
}

/** Tell every other device on this audit to start again too.
 *
 *  "Start again" on one tablet only ever cleared that tablet — the shared
 *  record kept whatever it had, and the next sync on any OTHER device, or
 *  this same one, pulled it straight back in. Sarel hit this directly: a
 *  truncate held for a few seconds and then the same checks were back,
 *  because a second tablet that was never reset pushed its own old answers
 *  into the table the moment it next synced. Reset is now pushed too, as a
 *  row every device already polls for — see the boundary check in
 *  useSharedRecord's sync() below, which is what actually acts on it.
 *
 *  Fire-and-forget: a reset must never fail, or wait, on a network call. A
 *  device with no signal right now will push this the moment it gets any —
 *  same as every other row — and a device that never comes back online was
 *  never going to resurrect anything anyway. */
export async function pushReset(entity: string, visit: string): Promise<void> {
  const passphrase = local.get(PASS_KEY);
  if (!passphrase) return;
  const row: SharedRow = { kind: "reset", id: "reset", updated_at: Date.now(), payload: { at: Date.now() } };
  try {
    await fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passphrase, entity, visit, since: null, records: [row] }),
    });
  } catch {
    /* Said nowhere, because there is nowhere on the Reset screen that is
       about the network — the local wipe this follows already succeeded and
       is the thing the screen confirms. */
  }
}

/** Rows from the record, shaped into the bundle the merge already understands. */
export function bundleFromRows(entity: string, visit: string, rows: SharedRow[]): Bundle {
  const responses: Record<string, Response> = {};
  const verifications: Record<string, Verification> = {};
  const systems: Record<string, SystemAssessment> = {};
  const feedback: Record<string, FeedbackNote[]> = {};
  const captures: Capture[] = [];
  const adhoc: AdHocItem[] = [];
  const findings: Finding[] = [];
  const hazards: Hazard[] = [];
  const safetyFindings: SafetyFinding[] = [];
  const interviewDays: InterviewDay[] = [];
  const siteDays: SiteDay[] = [];
  const evidenceItems: EvidenceItem[] = [];
  const ppeChecks: PpeCheck[] = [];
  const siteAccessLogs: SiteAccessLog[] = [];
  const toolboxTalks: ToolboxTalk[] = [];
  const incidentReports: IncidentReport[] = [];
  const attendanceRegisters: AttendanceRegister[] = [];

  for (const r of rows) {
    if (r.kind === "response") responses[r.id] = r.payload as Response;
    else if (r.kind === "verification") verifications[r.id] = r.payload as Verification;
    else if (r.kind === "system") systems[r.id] = r.payload as SystemAssessment;
    else if (r.kind === "feedback") feedback[r.id] = (r.payload ?? []) as FeedbackNote[];
    else if (r.kind === "capture") captures.push(r.payload as Capture);
    else if (r.kind === "adhoc") adhoc.push(r.payload as AdHocItem);
    else if (r.kind === "finding") findings.push(r.payload as Finding);
    else if (r.kind === "hazard") hazards.push(r.payload as Hazard);
    else if (r.kind === "safetyFinding") safetyFindings.push(r.payload as SafetyFinding);
    else if (r.kind === "interviewDay") interviewDays.push(r.payload as InterviewDay);
    else if (r.kind === "siteDay") siteDays.push(r.payload as SiteDay);
    else if (r.kind === "evidenceItem") evidenceItems.push(r.payload as EvidenceItem);
    else if (r.kind === "ppeCheck") ppeChecks.push(r.payload as PpeCheck);
    else if (r.kind === "siteAccessLog") siteAccessLogs.push(r.payload as SiteAccessLog);
    else if (r.kind === "toolboxTalk") toolboxTalks.push(r.payload as ToolboxTalk);
    else if (r.kind === "incidentReport") incidentReports.push(r.payload as IncidentReport);
    else if (r.kind === "attendanceRegister") attendanceRegisters.push(r.payload as AttendanceRegister);
  }

  /* Inspections count too. They did not, which understated the number on a
     screen whose entire job is to say how much evidence has no second copy —
     and an inspection's photograph was the one kind that had none at all. */
  const noCopy = (list: Attachment[] | undefined) =>
    (list ?? []).filter((a) => a.kind === "photo" && !a.unavailable && !a.cloudUrl).length;
  const photographsNotUploaded =
    Object.values(responses).reduce(
      (n, r) => n + noCopy((r.attachments ?? []) as Attachment[]),
      0
    ) + adhoc.reduce((n, i) => n + noCopy(i.attachments as Attachment[]), 0);

  return {
    meta: {
      kind: BUNDLE_KIND,
      version: BUNDLE_VERSION,
      entity,
      visit,
      exportedBy: "the shared record",
      exportedAt: Date.now(),
      counts: {
        responses: Object.keys(responses).length,
        findings: findings.length,
        hazards: hazards.length,
        verifications: Object.keys(verifications).length,
      },
      photographsNotUploaded,
    },
    visit: { responses, verifications, captures, feedback, adhoc, systems },
    findings,
    hazards,
    safetyFindings,
    interviewDays,
    siteDays,
    evidenceItems,
    ppeChecks,
    siteAccessLogs,
    toolboxTalks,
    incidentReports,
    attendanceRegisters,
  };
}

export type SharedState =
  | "off"          // nothing configured for this deployment
  | "locked"       // configured, but this device has not been given the passphrase
  | "offline"      // no signal
  | "syncing"
  | "synced"
  | "retrying"     // the last attempt failed, but not often enough to call it broken
  | "error";

export interface SharedRecord {
  state: SharedState;
  /** Which of the three server variables the deployment is missing, by NAME.
   *  Empty on a configured deployment and on a device that has never reached
   *  the probe — see the note on GET /api/sync for why naming the absent ones
   *  discloses nothing. It exists so "not set up" can say WHICH, instead of
   *  sending somebody guessing through the Vercel dashboard. */
  missing: string[];
  /** Never the passphrase itself — only whether this device has one. */
  unlocked: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  /** What the last sync moved, for the pre-flight screen and the export sheet. */
  pushed: number;
  pulled: number;
  syncNow: () => void;
  unlock: (passphrase: string) => Promise<string | null>;
  forget: () => void;
}

/** Poll rather than subscribe. A live socket on an apron is a battery cost for
 *  a latency nobody is waiting on: two auditors on the same audit need each
 *  other's work within a minute, not within a second. */
const EVERY_MS = 30_000;
/** Consecutive failed attempts before the status turns red. One dropped request
 *  on a site network is normal and the next tick fixes it — saying "not
 *  syncing" for that taught auditors to ignore the red state (10 Dec 2026). */
const FAILS_BEFORE_ERROR = 3;
/** How long one sync request may take, and the pause before its one retry. */
const SYNC_TIMEOUT_MS = 25_000;
const RETRY_PAUSE_MS = 2_000;
/** Largest push request, in characters. Under the host's ~4.5 MB limit with room
 *  for the passphrase, cursor and JSON framing. */
const BATCH_CHARS = 1_500_000;

export function useSharedRecord(): SharedRecord {
  const entity = useStore((s) => s.entity);
  const visit = useStore((s) => s.visit);
  const hydrated = useStore((s) => s.hydrated);
  const importBundle = useStore((s) => s.importBundle);
  const resetVisit = useStore((s) => s.resetVisit);
  /* Bumped by every commit. Watching it is what turns "your work reaches the
     team within half a minute" into "within a few seconds of pressing Save",
     which is the difference between a shared record an auditor trusts and one
     they keep poking at to see whether it has caught up. */
  const lastSavedAt = useStore((s) => s.lastSavedAt);

  const [available, setAvailable] = useState<boolean | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  /* Only the part of the state a sync actually decides. Everything else —
     off, locked, offline — is DERIVED below rather than stored, so the two can
     never disagree about which is true. */
  const [syncState, setSyncState] = useState<"idle" | "syncing" | "synced" | "error">("idle");
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [fails, setFails] = useState(0);
  const [moved, setMoved] = useState({ pushed: 0, pulled: 0 });
  /* A ref, not state: a re-render in the middle of a sync must not start a
     second one, and two syncs racing is how a device pushes its own stale copy
     over the answer it just pulled. */
  const running = useRef(false);
  const pageAgain = useRef(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      /* Read after the await, not before: this component is server-rendered
         too, and localStorage does not exist there. */
      const j = await fetch("/api/sync")
        .then((r) => r.json() as Promise<{ available?: boolean; missing?: string[] }>)
        .catch(() => null);
      if (!live) return;
      setUnlocked(!!local.get(PASS_KEY));
      if (j) {
        setAvailable(!!j.available);
        /* Deliberately NOT remembered across launches the way `available` is.
           An offline device should say "waiting for signal", not recite a list
           of variables it cannot currently check — and a deployment that got
           configured since the last launch would otherwise keep showing the
           stale list until somebody happened to be online. */
        setMissing(Array.isArray(j.missing) ? j.missing : []);
        local.set(AVAIL_KEY, j.available ? "1" : "0");
      } else {
        /* No answer. Fall back to what this device last learned rather than
           declaring there is no shared record — see AVAIL_KEY. */
        setAvailable(local.get(AVAIL_KEY) === "1");
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const sync = useCallback(async () => {
    if (running.current || !available || !hydrated) return;
    const passphrase = local.get(PASS_KEY);
    if (!passphrase) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncState("idle");
      return;
    }
    running.current = true;
    setSyncState("syncing");
    try {
      if (local.get(pushResyncKey(entity, visit)) !== RESYNC_VERSION) {
        local.del(pushedKey(entity, visit));
        local.set(pushResyncKey(entity, visit), RESYNC_VERSION);
      }
      const since = Number(local.get(pushedKey(entity, visit)) ?? 0);
      const allRecords = rowsToPush(since);
      const cursor = local.get(cursorKey(entity, visit));
      /* Oldest first, in requests that each fit the host's body limit. Every
         batch but the last is push-only; the last one also pulls. */
      const batches = allRecords.length ? batchRows(allRecords, BATCH_CHARS) : [[]];
      let pushedTo = since;
      const records: SharedRow[] = batches[batches.length - 1];
      let body = "";
      type Answer = {
        error?: string;
        records?: SharedRow[];
        cursor?: string | null;
        written?: number;
        pulled?: number;
        confirmed?: ConfirmedRow[];
        more?: boolean;
      };
      /* ONE ATTEMPT, with a deadline. A request that hangs used to hold
         `running` for ever, so every later tick returned early and the status
         never moved. Anything that is not a clean JSON answer — the browser
         dropping the connection, a gateway timeout page, a 502 from the
         record store — is the same transient thing from this device's side. */
      const attempt = async (): Promise<
        { res: { ok: boolean; status: number }; json: Answer } | { transient: string }
      > => {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), SYNC_TIMEOUT_MS);
        try {
          const r = await fetch("/api/sync", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
            signal: ctl.signal,
          });
          const j = (await r.json().catch(() => null)) as Answer | null;
          if (!j) return { transient: `The server answered ${r.status} without data.` };
          if (r.status >= 502 && r.status <= 504)
            return { transient: j.error ?? `The shared record answered ${r.status}.` };
          return { res: { ok: r.ok, status: r.status }, json: j };
        } catch (e) {
          return {
            transient:
              e instanceof DOMException && e.name === "AbortError"
                ? "The shared record took too long to answer."
                : "No answer from the server (connection dropped).",
          };
        } finally {
          clearTimeout(timer);
        }
      };
      /* A dropped request on site signal is normal, and the very next request
         usually works. Try once more after a short pause before calling it a
         failed sync — pushing is safe to repeat (the record store keeps the
         newer row, and the watermark only moves on confirmation). */
      const send = async () => {
        let g = await attempt();
        if ("transient" in g) {
          await new Promise((r) => setTimeout(r, RETRY_PAUSE_MS));
          g = await attempt();
        }
        return g;
      };
      const fail = (message: string) => {
        setLastError(message);
        setFails((n) => n + 1);
        setSyncState("error");
      };
      /* Earlier batches: push only, and move the watermark as each one is
         confirmed, so a failure part-way still keeps what already got through. */
      for (let b = 0; b < batches.length - 1; b++) {
        body = JSON.stringify({
          passphrase, entity, visit, since: cursor, records: batches[b], pull: false,
        });
        const g = await send();
        if ("transient" in g) return fail(g.transient);
        if (!g.res.ok) {
          if (g.res.status === 401) {
            local.del(PASS_KEY);
            setUnlocked(false);
            setFails(FAILS_BEFORE_ERROR);
            setLastError(g.json.error ?? "That team passphrase is not right.");
            setSyncState("error");
            return;
          }
          return fail(g.json.error ?? `The shared record answered ${g.res.status}.`);
        }
        const next = nextPushWatermark(batches[b], g.json.confirmed ?? [], pushedTo);
        if (next === pushedTo)
          return fail(
            "Some of this device's captures could not be confirmed as shared. Nothing is lost — they stay queued and this device will keep trying."
          );
        pushedTo = next;
        local.set(pushedKey(entity, visit), String(pushedTo));
      }
      body = JSON.stringify({ passphrase, entity, visit, since: cursor, records });
      const got = await send();
      if ("transient" in got) return fail(got.transient);
      const { res, json } = got;
      if (!res.ok) {
        /* A wrong passphrase is the one failure that should stop trying: the
           device is not going to guess it on the next tick. */
        if (res.status === 401) {
          local.del(PASS_KEY);
          setUnlocked(false);
          setFails(FAILS_BEFORE_ERROR);
        } else setFails((n) => n + 1);
        setLastError(json.error ?? `The shared record answered ${res.status}.`);
        setSyncState("error");
        return;
      }

      const rows = json.records ?? [];

      /* A reset voids everything at or before it — pushed by this device
         moments ago, or by any other device on this audit. Checked before
         anything else is applied: this device pulling its own reset back is
         exactly as in need of the wipe as it pulling somebody else's, which
         is the whole point — "Start again" used to only ever clear the
         tablet it was pressed on, and the shared record handed the old
         answers straight back on the next sync, from this device or
         another one that was never reset at all. The boundary is the
         SERVER's clock on the reset row, never a device's own, for the same
         reason the pull cursor already is: a device's clock is not proof of
         anything. */
      const resetRows = rows.filter((r) => r.kind === "reset");
      const storedBoundary = Number(local.get(resetBoundaryKey(entity, visit)) ?? 0);
      const pulledBoundary = resetRows.reduce(
        (max, r) => Math.max(max, Date.parse(r.server_at ?? "") || 0),
        0
      );
      const boundary = Math.max(storedBoundary, pulledBoundary);
      if (boundary > storedBoundary) {
        /* The same wipe the Reset panel's own "this visit" button runs —
           this is that button, pressed by the network instead of a finger. */
        resetVisit();
        local.set(resetBoundaryKey(entity, visit), String(boundary));
      }
      /* Never apply a row from at or before the boundary, reset rows
         themselves aside — a device that was offline across the reset and
         comes back with a long-stale cursor must not un-wipe itself with
         its own first pull. */
      const applicable = rows.filter(
        (r) => r.kind !== "reset" && (Date.parse(r.server_at ?? "") || 0) > boundary
      );
      for (const r of applicable) {
        if (r.kind === "auditMeta")
          useStore.getState().applyAuditMeta(entity, visit, r.payload as Parameters<ReturnType<typeof useStore.getState>["applyAuditMeta"]>[2]);
      }

      /* How many of the pulled rows CHANGED something on this device.

         The cursor deliberately overlaps — see the note in /api/sync — so the
         last minute of the team's work comes back on every sync. Reporting the
         raw row count would leave a device that has caught up saying it pulled
         four records, over and over, which reads as churn nobody can explain.
         What an auditor wants to know is what arrived that they did not have. */
      let changed = 0;
      /* A refusal is a string. It means NOTHING was applied — the bundle named
         an audit this device is no longer in, which happens if somebody
         switches airport or visit while a sync is in flight. */
      let refused: string | null = null;
      if (applicable.length) {
        /* Same rules as the file merge — evidence unioned, newer wins, and a
           record both sides changed reported rather than swallowed. */
        const report = importBundle(bundleFromRows(entity, visit, applicable));
        if (typeof report === "string") {
          refused = report;
        } else {
          changed =
            report.responses.added.length +
            report.responses.updated.length +
            report.findings.added.length +
            report.findings.updated.length +
            report.hazards.added.length +
            report.hazards.updated.length +
            report.verifications.added.length +
            report.verifications.updated.length +
            report.attachmentsAdded +
            report.progressAdded;
        }
      }
      /* THE CURSOR MOVES ONLY IF THE ROWS WERE APPLIED — the same rule as the
         push watermark below, which already said it: a failed sync must
         re-send, not skip. Advancing past rows a refused merge threw away
         would mean this device never pulls them again, and another auditor's
         afternoon would simply never appear on it. */
      if (json.cursor && !refused) local.set(cursorKey(entity, visit), json.cursor);
      /* Only move the push watermark as far as squawk_push actually CONFIRMS
         — see nextPushWatermark's own header for why a 200 response is not
         enough on its own. A record this round could not confirm stays
         below the watermark, so the very next sync sends it again rather
         than silently never sending it again. */
      const watermark = nextPushWatermark(records, json.confirmed ?? [], pushedTo);
      const pushIncomplete = records.length > 0 && watermark === pushedTo;
      if (records.length && watermark !== pushedTo) local.set(pushedKey(entity, visit), String(watermark));
      setMoved({ pushed: json.written ?? 0, pulled: changed });
      setLastSyncAt(Date.now());
      /* Said, not swallowed. The next sync will fetch the same rows again and
         apply them once the device is back on the audit they belong to. */
      setLastError(
        refused ??
          (pushIncomplete
            ? "Some of this device's captures could not be confirmed as shared. Nothing is lost — they stay queued and this device will keep trying."
            : null)
      );
      setFails(refused || pushIncomplete ? (n) => n + 1 : 0);
      setSyncState(refused || pushIncomplete ? "error" : "synced");
      /* More of the audit is waiting on the server — fetch the next page now
         rather than in 30 seconds. */
      if (json.more && !refused) pageAgain.current = true;
    } catch {
      setLastError("Could not reach the shared record.");
      setFails((n) => n + 1);
      setSyncState("error");
    } finally {
      running.current = false;
      if (pageAgain.current) {
        pageAgain.current = false;
        setTimeout(() => void sync(), 300);
      }
    }
  }, [available, hydrated, entity, visit, importBundle, resetVisit]);

  /* Saved something? Push it, shortly. Debounced rather than immediate because
     answering a check is often three or four saves in a row — one sync at the
     end of that is what should go up, not four. */
  useEffect(() => {
    if (!available || !unlocked || !lastSavedAt) return;
    const t = setTimeout(() => void sync(), 2500);
    return () => clearTimeout(t);
  }, [lastSavedAt, available, unlocked, sync]);

  /* The loop, plus a sync the moment signal comes back — an auditor walking out
     of a substation should not wait half a minute to see the team's work.
     PLUS a sync the moment this tab comes back into view — found 14 October
     2026, after a rating pushed from one browser still had not shown up on
     another: a background tab's setInterval is throttled by the browser (a
     minute or more is common once it has been backgrounded a while), so a
     second browser sitting behind another window could be well past the
     30-second interval before its next tick actually ran. Switching to it is
     exactly when somebody is about to look at whether the other one's work
     arrived, so that is also exactly when it should check. */
  useEffect(() => {
    if (!available || !unlocked) return;
    /* The first sync is scheduled rather than called: it lets the screen paint
       before the network starts, which on a tablet coming up on an apron is the
       order that matters. */
    const first = setTimeout(() => void sync(), 0);
    const t = setInterval(() => void sync(), EVERY_MS);
    const onOnline = () => void sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [available, unlocked, sync]);

  const unlock = useCallback(
    async (passphrase: string): Promise<string | null> => {
      const given = passphrase.trim();
      if (!given) return "Enter the team passphrase.";
      /* Checked against the server before it is kept, so a typo is caught here
         rather than by a sync that quietly never works. */
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passphrase: given, entity, visit, since: null, records: [] }),
      }).catch(() => null);
      if (!res) return "Could not reach the shared record. Try again where there is signal.";
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        return j.error ?? `The shared record answered ${res.status}.`;
      }
      local.set(PASS_KEY, given);
      setUnlocked(true);
      return null;
    },
    [entity, visit]
  );

  const forget = useCallback(() => {
    local.del(PASS_KEY);
    setUnlocked(false);
  }, []);

  /* Derived, in one place, in the order that answers "why is nothing syncing?"
     from the outside in: is there a record at all, has this device been let in,
     is there signal, and only then what the last attempt did. */
  const state: SharedState =
    !available
      ? "off"
      : !unlocked
        ? "locked"
        : typeof navigator !== "undefined" && !navigator.onLine
          ? "offline"
          : syncState === "idle"
            ? "syncing"
            : syncState === "error" && fails < FAILS_BEFORE_ERROR
              ? "retrying"
              : syncState;

  return {
    state,
    missing,
    unlocked,
    lastSyncAt,
    lastError,
    pushed: moved.pushed,
    pulled: moved.pulled,
    syncNow: () => void sync(),
    unlock,
    forget,
  };
}

/* One poller for the whole app.
 *
 *  The status is wanted in three places — the export sheet, the pre-flight
 *  screen, and a dot on the nav — and three copies of the hook would be three
 *  timers asking the same question on three different beats, which is both
 *  wasteful on a phone and a good way to have two syncs race. AppShell mounts
 *  it once; everything else reads it. */
const Ctx = createContext<SharedRecord | null>(null);

export function SharedRecordProvider({ children }: { children: ReactNode }) {
  const value = useSharedRecord();
  return createElement(Ctx.Provider, { value }, children);
}

/** The shared record's status, from anywhere inside the app shell. Returns null
 *  outside it, which reads correctly as "nothing to say". */
export function useShared(): SharedRecord | null {
  return useContext(Ctx);
}
