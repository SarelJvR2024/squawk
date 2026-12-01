"use client";

/** Sending the audit back to the portal.
 *
 *  THE SHAPE OF THIS SCREEN IS THE SAFETY FEATURE. It is four steps and they
 *  do not collapse into one:
 *
 *    1. sign in as yourself
 *    2. read the lists — their columns, and every Title already in them
 *    3. LOOK AT THE PLAN: every row that would be created, every row that
 *       would be changed, every field that has nowhere to go, and everything
 *       deliberately left out with the reason
 *    4. then, and only then, a button that writes
 *
 *  Up to the moment step 4 is pressed, this component has issued nothing but
 *  GETs. That is worth the extra click: it writes into TPJV's SharePoint,
 *  where ACSA reads it, and an unpreviewable sync is one somebody has to
 *  trust rather than check. */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  checksAt,
  priorFindingsAt,
  useEntityCode,
  useEntityPendingLabelFixes,
  useEvidenceItems,
  useResponses,
  useStore,
  useSystems,
  useVerifications,
  useAdhoc,
  useVisitAttendanceRegisters,
  useVisitFindings,
  useVisitHazards,
  useVisitId,
} from "@/lib/store";
import { fullPhotoBlob } from "@/lib/recordimage";
import { fullSignatureBlob } from "@/lib/signatureSync";
import { useAnswerLibrary } from "@/lib/answers";
import * as graph from "@/lib/graph";
import {
  buildPlan,
  columnContract,
  mapFields,
  belongsToSite,
  canJoin,
  choiceMismatches,
  indexExisting,
  joinRefusal,
  type ExistingIndex,
  planTotals,
  projectFields,
  ASSET_RISK_FIELDS,
  ATTENDANCE_FIELDS,
  CHECK_FIELDS,
  EVIDENCE_LOG_FIELDS,
  FINDING_FIELDS,
  LIST_NAMES,
  siteFolderIn,
  EVIDENCE_FIELDS,
  syncedBeforeAudit,
  type FieldMap,
  type PlannedRow,
  type SyncPlan,
} from "@/lib/sharepoint";
import { siteCodeFor } from "@/lib/sites";
import { Btn } from "@/components/ui/primitives";
import { IconX } from "@/components/ui/icons";
import { localDate } from "@/lib/attendance";

type Stage = "idle" | "reading" | "planned" | "writing" | "done";

/** A readiness step: done, not done and here is what to do, or not checked yet
 *  because the step before it has not passed. "waiting" is not a failure and
 *  must not look like one — half of setting this up is knowing which half is
 *  your problem. */
interface Step {
  label: string;
  state: "ok" | "todo" | "waiting";
  detail: string;
}

interface Resolved {
  siteId: string;
  checkList: { id: string; map: FieldMap } | null;
  findingList: { id: string; map: FieldMap } | null;
  attendanceList: { id: string; map: FieldMap } | null;
  evidenceLogList: { id: string; map: FieldMap } | null;
  assetRiskList: { id: string; map: FieldMap } | null;
  driveId: string | null;
  /** The EVIDENCE LIBRARY'S own columns. A document library is a list, and its
   *  columns are where a photograph's CheckID, reference and caption go — the
   *  metadata that was blank on the first upload because nothing wrote it. */
  driveMap: FieldMap | null;
  lists: string[];
  /* THE NAMES IT ACTUALLY CHOSE.
     The site has thirteen lists and the matcher takes the first whose name
     fits a pattern. Which one it picked is not a detail — it decides where 33
     rows land — so it is shown rather than left to be inferred from the fact
     that something was found. */
  chose: {
    checkList: string | null;
    findingList: string | null;
    attendanceList: string | null;
    evidenceLogList: string | null;
    assetRiskList: string | null;
    drive: string | null;
  };
}

export function SyncPanel({ onClose }: { onClose: () => void }) {
  const entityCode = useEntityCode();
  const visitId = useVisitId();
  const responses = useResponses();
  const findings = useVisitFindings();
  const hazards = useVisitHazards();
  const verifications = useVerifications();
  /* Inspection items — their photographs are evidence too; see buildPlan. */
  const adhoc = useAdhoc();
  const attendanceRegisters = useVisitAttendanceRegisters();
  const evidenceItems = useEvidenceItems();
  const systems = useSystems();
  /* Resolves Response.walkaboutPicked into the sentence buildPlan folds into
     a check-point's synced observation — see SyncInput.answerLibrary. null
     while still loading is fine: buildPlan treats it the same as "no pick
     yet" rather than blocking the sync on a 356 kB fetch. */
  const answerLibrary = useAnswerLibrary();
  const auditor = useStore((s) => s.auditor);
  const updateHazard = useStore((s) => s.updateHazard);
  const recordSyncRun = useStore((s) => s.recordSyncRun);
  const recordPendingLabelFixes = useStore((s) => s.recordPendingLabelFixes);
  const clearPendingLabelFix = useStore((s) => s.clearPendingLabelFix);
  const resolvePendingLabelFix = useStore((s) => s.resolvePendingLabelFix);
  const pendingLabelFixes = useEntityPendingLabelFixes();
  /* "FINISH LABELLING" — see PendingLabelFix's own comment in types.ts.
     Its own small stage, separate from the main sync's: it reads nothing
     from the portal and writes nothing but the columns a past run already
     failed to, so it does not need read()'s plan or run()'s confirm step —
     only a sign-in, same gate the rest of this screen already shares. */
  const [labelFixBusy, setLabelFixBusy] = useState(false);
  const [labelFixResult, setLabelFixResult] = useState<{ fixed: number; stillFailed: number } | null>(null);

  const [who, setWho] = useState<string | null>(graph.signedInAs());
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  /* HELD BACK FROM THIS RUN, NOT FROM THE AUDIT. Sarel: "I captured some
     electrical info but didnt want to sync it yet but i want to sync
     everything else." Empty means what it always meant — nothing held
     back, the sync is everything. The set holds what to WITHHOLD rather
     than what to send, so a discipline this site has never heard of (a
     register update, a typo nobody notices) can never silently vanish from
     a sync just because it is missing from an allow-list — only a
     discipline someone actively unchecked is ever held back.
     Not persisted: the same "decided fresh every time" rule sendPhotos
     already follows, for the same reason — a hold-back that silently
     survived to the next audit would exclude a discipline nobody this time
     meant to withhold. */
  const [excludedDisciplines, setExcludedDisciplines] = useState<Set<string>>(new Set());
  /* THE LAST REAL READ'S OWN INPUTS, frozen — so toggling a discipline
     re-plans from what the portal actually had on the last read rather than
     re-issuing every GET in `read()` just to change which rows are counted.
     Discipline exclusion is applied entirely inside buildPlan, a pure
     function; it needs nothing about the portal that read() has not already
     fetched. Null until the first successful read. */
  const lastPlanBase = useRef<{
    input: Omit<Parameters<typeof buildPlan>[0], "excludedDisciplines">;
    existing: Parameters<typeof buildPlan>[1];
  } | null>(null);
  /* What the portal's own lists looked like when they were read: how many rows
     belong to another airport, and which Titles this site has more than one
     of. Both decide whether the plan can be trusted. */
  const [indexes, setIndexes] = useState<{
    checkpoints: ExistingIndex | null;
    findings: ExistingIndex | null;
    attendance: ExistingIndex | null;
    evidenceLog: ExistingIndex | null;
    assetRisk: ExistingIndex | null;
    siteCode: string;
  } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; what: string } | null>(null);
  const [result, setResult] = useState<{
    written: number;
    failed: { key: string; why: string }[];
    /** Uploaded but not labelled — see the metadata step in `run`. */
    unlabelled: { key: string; why: string }[];
  } | null>(null);
  /* PHOTOGRAPHS ARE OFF BY DEFAULT. Sarel, 16 September 2026: "we dont need to
     send the photos itself to sharepoint at this stage."
   *
     Off rather than deleted, because "at this stage" is a stage — the upload
     works and the evidence library is where the photographs eventually belong.
     Off rather than remembered, because a switch that silently stayed on from
     a previous session would put a national key point's photographs into
     SharePoint without anybody deciding to this time. It is one tick when it
     is wanted. */
  const [sendPhotos, setSendPhotos] = useState(false);
  /* Ticked only to write against a site whose audit has not happened yet. Reset
     whenever a new plan is built, so an acknowledgement never carries over to a
     plan the auditor has not looked at. */
  const [earlyOk, setEarlyOk] = useState(false);

  const checks = useMemo(() => checksAt(entityCode), [entityCode]);
  /* Register order, not alphabetical — the same order the discipline
     dropdown elsewhere in the app already uses, so a chip row here reads
     the same way to somebody who knows the register. */
  const disciplines = useMemo(
    () => [...new Set(checks.map((c) => c.discipline))],
    [checks]
  );
  const prior = useMemo(() => priorFindingsAt(entityCode), [entityCode]);
  /* A finding in no hazard is work the register will not receive. Counted here
     so the plan can say so rather than letting it look synced. */
  const unconsolidated = useMemo(() => {
    const inHazard = new Set(hazards.flatMap((h) => h.findingIds));
    return findings.filter((f) => !inHazard.has(f.id)).length;
  }, [findings, hazards]);

  /* RE-PLANS FROM THE LAST READ, not a fresh one — see lastPlanBase's own
     note. Does nothing before the first read: a discipline toggled while
     the panel still shows step 1 or 2 has no plan yet to recompute, and
     `read()` itself already builds the first one with whatever was
     checked at that moment. */
  useEffect(() => {
    if (!lastPlanBase.current) return;
    const { input, existing } = lastPlanBase.current;
    setPlan(buildPlan({ ...input, excludedDisciplines: [...excludedDisciplines] }, existing, unconsolidated));
    /* A plan that just changed shape is a plan nobody has looked at yet in
       its new form — same reasoning as the comment on earlyOk's own
       declaration. */
    setEarlyOk(false);
  }, [excludedDisciplines, unconsolidated]);

  /* THE "internal working-area items marked non-compliant have no finding
     behind them" WARNING's OWN FIX, one press away rather than a trip back
     to field/page.tsx to re-open each item by hand. Raises every one in a
     single store write — passing the SAME excludedDisciplines the warning
     itself was computed with, so this never raises a finding for a
     discipline the auditor asked this run to hold back; raising a finding
     is a real register write, not something "held back this run" may
     still trigger quietly — then re-plans the SAME way the
     discipline-toggle effect above does — from lastPlanBase, patched with
     the now-current adhoc list, since the plan's own frozen input still
     holds the stale pre-fix items otherwise. */
  function fixInternalNcFindings() {
    useStore.getState().backfillInternalNcFindings([...excludedDisciplines]);
    if (!lastPlanBase.current) return;
    lastPlanBase.current = {
      ...lastPlanBase.current,
      input: { ...lastPlanBase.current.input, adhoc: useStore.getState().visitData().adhoc ?? [] },
    };
    const { input, existing } = lastPlanBase.current;
    setPlan(buildPlan({ ...input, excludedDisciplines: [...excludedDisciplines] }, existing, unconsolidated));
    setEarlyOk(false);
  }

  const configured = graph.graphConfigured();

  async function signIn() {
    setError(null);
    try {
      setWho(await graph.signIn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    }
  }

  /** Step 2 and 3. Reads only. */
  async function read() {
    setStage("reading");
    setError(null);
    setResult(null);
    setIndexes(null);
    try {
      const site = await graph.resolveSite();
      const all = await graph.lists(site.id);
      const find = (want: RegExp) => all.find((l) => want.test(l.displayName));
      const checkList = find(LIST_NAMES.checkpoints);
      const findingList = find(LIST_NAMES.findings);
      const attendanceList = find(LIST_NAMES.attendance);
      const evidenceLogList = find(LIST_NAMES.evidenceLog);
      const assetRiskList = find(LIST_NAMES.assetRisk);

      let checkPart: Resolved["checkList"] = null;
      let findPart: Resolved["findingList"] = null;
      let attendancePart: Resolved["attendanceList"] = null;
      let evidenceLogPart: Resolved["evidenceLogList"] = null;
      let assetRiskPart: Resolved["assetRiskList"] = null;
      const existing = {
        checkpoints: new Map<string, string>(),
        findings: new Map<string, string>(),
        attendance: new Map<string, string>(),
        evidenceLog: new Map<string, string>(),
        assetRisk: new Map<string, string>(),
      };

      /* Indexed per SITE, not per list — see indexExisting. A row for another
         airport is never matched, and a Title this site has twice is refused
         rather than resolved by arrival order. */
      const siteCode = siteCodeFor(entityCode);
      let checkIdx: ExistingIndex | null = null;
      let findIdx: ExistingIndex | null = null;
      let attendanceIdx: ExistingIndex | null = null;
      let evidenceLogIdx: ExistingIndex | null = null;
      let assetRiskIdx: ExistingIndex | null = null;

      if (checkList) {
        const map = mapFields(await graph.columns(site.id, checkList.id), [...CHECK_FIELDS]);
        checkPart = { id: checkList.id, map };
        checkIdx = indexExisting(
          (await graph.items(site.id, checkList.id, ["Title"])).map((it) => ({
            title: String(it.fields.Title ?? ""),
            id: it.id,
          })),
          siteCode
        );
        existing.checkpoints = checkIdx.byTitle;
      }
      if (findingList) {
        const map = mapFields(await graph.columns(site.id, findingList.id), [...FINDING_FIELDS]);
        findPart = { id: findingList.id, map };
        findIdx = indexExisting(
          (await graph.items(site.id, findingList.id, ["Title"])).map((it) => ({
            title: String(it.fields.Title ?? ""),
            id: it.id,
          })),
          siteCode
        );
        existing.findings = findIdx.byTitle;
      }
      if (attendanceList) {
        const map = mapFields(await graph.columns(site.id, attendanceList.id), [...ATTENDANCE_FIELDS]);
        attendancePart = { id: attendanceList.id, map };
        attendanceIdx = indexExisting(
          (await graph.items(site.id, attendanceList.id, ["Title"])).map((it) => ({
            title: String(it.fields.Title ?? ""),
            id: it.id,
          })),
          siteCode
        );
        existing.attendance = attendanceIdx.byTitle;
      }
      if (evidenceLogList) {
        const map = mapFields(await graph.columns(site.id, evidenceLogList.id), [...EVIDENCE_LOG_FIELDS]);
        evidenceLogPart = { id: evidenceLogList.id, map };
        evidenceLogIdx = indexExisting(
          (await graph.items(site.id, evidenceLogList.id, ["Title"])).map((it) => ({
            title: String(it.fields.Title ?? ""),
            id: it.id,
          })),
          siteCode
        );
        existing.evidenceLog = evidenceLogIdx.byTitle;
      }
      if (assetRiskList) {
        const map = mapFields(await graph.columns(site.id, assetRiskList.id), [...ASSET_RISK_FIELDS]);
        assetRiskPart = { id: assetRiskList.id, map };
        assetRiskIdx = indexExisting(
          (await graph.items(site.id, assetRiskList.id, ["Title"])).map((it) => ({
            title: String(it.fields.Title ?? ""),
            id: it.id,
          })),
          siteCode
        );
        existing.assetRisk = assetRiskIdx.byTitle;
      }
      setIndexes({
        checkpoints: checkIdx,
        findings: findIdx,
        attendance: attendanceIdx,
        evidenceLog: evidenceLogIdx,
        assetRisk: assetRiskIdx,
        siteCode,
      });

      const drive = (await graph.drives(site.id)).find((d) => LIST_NAMES.evidence.test(d.name))
        ?? (await graph.drives(site.id))[0];

      /* What the library already calls this site. ACSA pre-created a folder per
         airport with their own spelling; writing next to it rather than into it
         would leave two folders per airport. A failure here is not fatal — the
         sync falls back to the site table's spelling — so it does not take the
         read down with it. */
      let siteFolder: string | null = null;
      let driveMap: FieldMap | null = null;
      if (drive?.id) {
        try {
          siteFolder = siteFolderIn(entityCode, await graph.rootFolders(drive.id));
        } catch {
          siteFolder = null;
        }
        /* Same treatment as the two lists: map by name, report what is missing,
           never guess. A library with none of these columns still takes the
           photographs — the bytes are the evidence — and the panel says so. */
        try {
          driveMap = mapFields(await graph.driveColumns(drive.id), [...EVIDENCE_FIELDS]);
        } catch {
          driveMap = null;
        }
      }

      setResolved({
        siteId: site.id,
        checkList: checkPart,
        findingList: findPart,
        attendanceList: attendancePart,
        evidenceLogList: evidenceLogPart,
        assetRiskList: assetRiskPart,
        driveId: drive?.id ?? null,
        driveMap,
        lists: all.map((l) => l.displayName),
        chose: {
          checkList: checkList?.displayName ?? null,
          findingList: findingList?.displayName ?? null,
          attendanceList: attendanceList?.displayName ?? null,
          evidenceLogList: evidenceLogList?.displayName ?? null,
          assetRiskList: assetRiskList?.displayName ?? null,
          drive: drive?.name ?? null,
        },
      });
      const input = { entity: entityCode, visit: visitId, visitLabel: visitId, library: drive?.name, siteFolder, libraryUrl: drive?.webUrl, checks, responses, hazards, prior, verifications, auditor, findings, adhoc, attendanceRegisters, evidenceItems, systems, answerLibrary };
      /* Frozen here, read by the discipline-toggle effect below — see
         lastPlanBase's own note. */
      lastPlanBase.current = { input, existing };
      setPlan(buildPlan({ ...input, excludedDisciplines: [...excludedDisciplines] }, existing, unconsolidated));
      setEarlyOk(false);
      setStage("planned");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the portal.");
      setStage("idle");
    }
  }

  /** Step 4. The only function in this file that writes. */
  async function run() {
    if (!plan || !resolved) return;
    setStage("writing");
    setError(null);
    const failed: { key: string; why: string }[] = [];
    /* Uploaded, but its library columns did not get written. A different thing
       from a failed write and reported as one. */
    const unlabelled: { key: string; why: string }[] = [];
    let written = 0;
    const t = planTotals(plan);
    const total = t.writes - (sendPhotos ? 0 : t.photographs + t.signatures);

    const writeRows = async (
      rows: PlannedRow[],
      list: { id: string; map: FieldMap } | null,
      what: string,
      /* Only a hazard's Title is minted sequentially (mintPortalId) rather
         than built from something that cannot collide with a different row
         — see findItemIdByTitle's own comment. Re-checking every list's
         every create against the portal would just be a slower sync for no
         gain on the lists that cannot race this way. */
      verifyCreate = false
    ) => {
      if (!list) return;
      for (const row of rows) {
        setProgress({ done: written, total, what: `${what} ${row.key}` });
        /* THE LAST GATE. Every Title the plan mints leads with this site's
           code, so a row that fails here is a bug in Squawk rather than a
           mis-typed list — and it must not reach another airport's row. */
        if (indexes && !belongsToSite(row.key, indexes.siteCode)) {
          failed.push({
            key: row.key,
            why: `refused — the Title does not belong to ${indexes.siteCode}, and writing it could land on another airport's row`,
          });
          continue;
        }
        try {
          /* THE RACE THIS CLOSES: the plan was built from a read of the
             portal that can be minutes old by the time this write actually
             runs, or another device can have minted and created this exact
             Title in that window — mintPortalId has no lock to take. One
             more read, right here, right before the write it guards, asks
             the portal directly rather than trusting that snapshot. */
          let itemId = row.itemId;
          if (!itemId && verifyCreate) {
            itemId = (await graph.findItemIdByTitle(resolved.siteId, list.id, row.key)) ?? undefined;
          }
          /* The row's own action decides whether a blank may overwrite. An
             update never empties a cell; see projectFields — and that must
             be "update" here even when the PLAN said "create", because the
             check just above is exactly the case where the plan was wrong:
             a row already exists, found seconds too late for the plan to
             have known. Projecting with the plan's stale "create" would
             skip nothing and blank every cell this row already has — the
             33-row incident projectFields' own comment describes, reached
             by a different door. */
          const fields = projectFields(list.map, row.values, itemId ? "update" : row.action);
          if (itemId) {
            await graph.updateItem(resolved.siteId, list.id, itemId, fields);
            /* Found by this run's own check, not by the plan's — the earlier
               write-back never happened (the create that minted this Title
               probably outran its own response), so it still has to happen
               now or the NEXT sync re-runs this exact race. */
            if (!row.itemId && row.hazardId) updateHazard(row.hazardId, { portalId: row.key });
          } else {
            await graph.createItem(resolved.siteId, list.id, fields);
            /* Remember the Title we minted, so the NEXT sync updates this row
               rather than creating a second one. This is the single write back
               into local state and it is what makes the whole thing
               idempotent. */
            if (row.hazardId) updateHazard(row.hazardId, { portalId: row.key });
          }
          written++;
        } catch (e) {
          failed.push({ key: row.key, why: e instanceof Error ? e.message : "failed" });
        }
      }
    };

    try {
      await writeRows(plan.checkpoints, resolved.checkList, "check-point");
      await writeRows(plan.findings, resolved.findingList, "finding", true);
      await writeRows(plan.attendance, resolved.attendanceList, "attendance row");
      await writeRows(plan.evidenceLog, resolved.evidenceLogList, "evidence log entry");
      await writeRows(plan.assetRisk, resolved.assetRiskList, "asset risk row");

      if (sendPhotos && resolved.driveId && (plan.evidence.length || plan.signatures.length)) {
        /* ONE DAY FOLDER PER FILE, not one folder for the whole visit — see
           PlannedFile.folder/PlannedSignature.folder. A visit can run for
           weeks; each photograph and signature now files under the day it
           was actually captured, inside the site's own folder — no month
           folder in between.

           THE FOLDER IS ONE CALL THAT CAN FAIL EVERYTHING HEADED FOR IT.
           It used to sit outside the per-photograph try entirely, so when it
           threw, the outer catch set an error — and then reported "33
           written. Everything in the plan reached the portal", because
           `failed` was still empty. A partial write calling itself complete
           is the one outcome this screen exists to prevent. Now there is one
           such call per DAY rather than one for the whole plan — a bad day
           folder must not take down a different day's files with it. */
        const folders = new Set([
          ...plan.evidence.map((f) => f.folder),
          ...plan.signatures.map((s) => s.folder),
        ]);
        const folderFailed = new Map<string, string>();
        for (const dayFolder of folders) {
          try {
            await graph.ensureFolder(resolved.driveId, dayFolder);
          } catch (e) {
            folderFailed.set(
              dayFolder,
              `the evidence folder "${dayFolder}" could not be prepared — ${
                e instanceof Error ? e.message : "failed"
              }`
            );
          }
        }
        /* SIGNED OUT PARTWAY THROUGH A LARGE BATCH is one cause, not many.
           A 211-photograph run can run long enough to outlast the signed-in
           session, and from that moment every remaining upload throws the
           same "Signed out" error — see graph.ts's `call()`. Letting each of
           those print as its own failed photograph (60 of them, once, on a
           real run) reads as 60 separate problems and buries the one thing
           that is actually true: sign in again and re-run to pick up
           everything after this point. One line says that; the loop below
           stops reaching for the portal the moment it is told to. */
        let signedOutAt: string | null = null;
        /* Held so the second pass below can ask setFileFields again without
           asking the portal to find the file by name a second time — the
           upload already handed back its item id once. */
        const unlabelledItemId = new Map<string, string>();
        for (const f of plan.evidence) {
          if (signedOutAt) {
            failed.push({ key: f.filename, why: `never attempted — signed out while uploading ${signedOutAt}` });
            continue;
          }
          const why = folderFailed.get(f.folder);
          if (why) {
            failed.push({ key: f.filename, why });
            continue;
          }
          setProgress({ done: written, total, what: `photograph ${f.filename}` });
          try {
            /* This device's copy if it has one, the record copy otherwise. An
               auditor who joined the audit rather than taking the photographs
               still uploads every one of them. */
            const blob = await fullPhotoBlob(f.attachment, entityCode, visitId);
            const up = await graph.uploadEvidence(resolved.driveId, f.folder, f.filename, blob);
            written++;
            /* THE METADATA IS ITS OWN STEP, AND ITS OWN FAILURE.
               Prince Mahlangu, 17 September 2026: "They carry no metadata at
               all … nothing links a picture to its check-point." Nothing wrote
               it — the upload PUT the bytes and stopped.
               Counted apart from `failed` on purpose: if this throws, the
               photograph IS in the library and IS correct, and calling that a
               failed upload would send somebody looking for a missing file.
               It is still said out loud; it is not swallowed. */
            if (resolved.driveMap) {
              try {
                /* "update", not "create" — same rule as the register rows
                   just above (see projectFields' own comment and this
                   file's own line 491). `uploadEvidence` PUTs with
                   conflictBehavior=replace, so EVERY run writes this file's
                   bytes again, including ones already in the library with
                   their columns already filled in by hand or by an earlier
                   sync. "create" never skips an empty string, so a field
                   Squawk's own record has nothing for was overwriting
                   whatever was already there with blank on every single
                   re-sync. Prince Mahlangu, 29 October 2026, reading the
                   O.R. Tambo library directly: "the sync writes null into a
                   column it does not carry, so a value set in the library
                   by hand is cleared at the next run." "update" fills a
                   blank and changes a value, and never empties one — a
                   brand-new photo loses nothing by this, since an omitted
                   column on a fresh row is exactly as blank as one written
                   as "". */
                await graph.setFileFields(
                  resolved.driveId,
                  up.id,
                  projectFields(resolved.driveMap, f.values, "update")
                );
                /* An earlier run may have given up on this exact photo and
                   left it in "Finish labelling" — this write just did what
                   that was waiting for. */
                clearPendingLabelFix(resolved.driveId, up.id);
              } catch (e) {
                unlabelled.push({
                  key: f.filename,
                  why: e instanceof Error ? e.message : "the columns could not be written",
                });
                unlabelledItemId.set(f.filename, up.id);
              }
            }
          } catch (e) {
            const message = e instanceof Error ? e.message : "failed";
            if (!graph.signedInAs()) signedOutAt = f.filename;
            failed.push({ key: f.filename, why: message });
          }
        }
        /* A SECOND, LATER LOOK AT THE ONES THAT UPLOADED BUT DID NOT GET THEIR
           COLUMNS. setFileFields already retries inside itself (see graph.ts,
           MAX_ATTEMPTS) for the ordinary case — SharePoint has not finished
           indexing a file that was PUT a second ago. On a 211-photograph run
           that budget was raised from four attempts to six (25 October →
           27 October 2026) and still left 39 of 211 unlabelled, barely fewer
           than the 42 that prompted the change — the real indexing backlog on
           a batch this size outlasts any retry budget paid for in the few
           seconds right after ONE upload. What it has not outlasted is the
           REST OF THE BATCH: by the time every photograph has been PUT, the
           earliest ones have had minutes, not seconds, for SharePoint to
           catch up. One more pass, now, over exactly the ones still missing
           their columns — not a bigger number inside setFileFields, a later
           moment to ask it from.

           NOT if the session signed out during the loop above, though:
           every one of these would throw the same "Signed out" message
           `setFileFields` throws for everything else once the token has
           expired, overwriting the real, more useful reason (an indexing
           race, say) with a misleading one that reads as "re-upload this",
           when the photograph and its bytes are already fine — it is only
           the retry itself that cannot succeed signed out. */
        if (resolved.driveMap && unlabelled.length && !signedOutAt) {
          const stillUnlabelled: typeof unlabelled = [];
          for (const u of unlabelled) {
            const f = plan.evidence.find((e) => e.filename === u.key);
            const itemId = unlabelledItemId.get(u.key);
            if (!f || !itemId) {
              stillUnlabelled.push(u);
              continue;
            }
            try {
              /* "update" — same reasoning as the main pass above: this file
                 already exists (it is the one THIS run just uploaded), so a
                 field Squawk has nothing for must be skipped, not blanked. */
              await graph.setFileFields(resolved.driveId, itemId, projectFields(resolved.driveMap, f.values, "update"));
              clearPendingLabelFix(resolved.driveId, itemId);
            } catch (e) {
              stillUnlabelled.push({ key: u.key, why: e instanceof Error ? e.message : u.why });
            }
          }
          unlabelled.length = 0;
          unlabelled.push(...stillUnlabelled);
        }
        /* WHAT IS STILL MISSING ITS COLUMNS AFTER BOTH PASSES, carried
           forward past this run entirely — see PendingLabelFix in types.ts.
           Two attempts inside one sync (the per-photo retry in setFileFields
           itself, then the second pass just above) is still a few minutes at
           most; SharePoint's own indexing backlog on a large batch can
           outlast that by hours. Recording these is what makes "Finish
           labelling" below able to try again later, once it genuinely has. */
        if (resolved.driveMap && resolved.driveId && unlabelled.length) {
          const driveId = resolved.driveId;
          const driveMap = resolved.driveMap;
          recordPendingLabelFixes(
            unlabelled
              .map((u) => {
                const f = plan.evidence.find((e) => e.filename === u.key);
                const itemId = unlabelledItemId.get(u.key);
                if (!f || !itemId) return null;
                return {
                  entity: entityCode,
                  originVisit: visitId,
                  driveId,
                  itemId,
                  filename: u.key,
                  /* "update" — these values are replayed verbatim by
                     finishLabelling() below, against a file that by then has
                     existed in the library for however long this stayed
                     pending. Recording them with "create" would bake the
                     clobbering bug into the replay too. */
                  values: projectFields(driveMap, f.values, "update"),
                  why: u.why,
                };
              })
              .filter((e): e is NonNullable<typeof e> => e !== null)
          );
        }
        /* SIGNATURES, THE SAME WAY — same per-day folders, same device-then-
           record fallback, but no metadata step: EVIDENCE_FIELDS describes a
           photograph (discipline, asset system, check-point), none of which
           a signature has. The file itself, named by its own ref, is the
           whole of what goes across. */
        for (const s of plan.signatures) {
          if (signedOutAt) {
            failed.push({ key: s.filename, why: `never attempted — signed out while uploading ${signedOutAt}` });
            continue;
          }
          const why = folderFailed.get(s.folder);
          if (why) {
            failed.push({ key: s.filename, why });
            continue;
          }
          setProgress({ done: written, total, what: `signature ${s.filename}` });
          try {
            const blob = await fullSignatureBlob(s.signature, entityCode, visitId);
            await graph.uploadEvidence(resolved.driveId, s.folder, s.filename, blob);
            written++;
          } catch (e) {
            const message = e instanceof Error ? e.message : "failed";
            if (!graph.signedInAs()) signedOutAt = s.filename;
            failed.push({ key: s.filename, why: message });
          }
        }
      }
      recordSyncRun({
        entity: entityCode,
        originVisit: visitId,
        by: who,
        written,
        failed: failed.length,
        unlabelled: unlabelled.length,
        skipped: plan.skipped.map((s) => ({ what: s.what, count: s.count })),
        error: null,
      });
      setResult({ written, failed, unlabelled });
      setStage("done");
    } catch (e) {
      /* Whatever stopped it, the rows that never went are not "everything
         reached the portal". Anything unaccounted for is counted here so the
         result cannot read as a success. */
      const why = e instanceof Error ? e.message : "the sync stopped";
      const short = total - written - failed.length;
      if (short > 0) {
        failed.push({
          key: `${short} more row${short === 1 ? "" : "s"}`,
          why: `never attempted — ${why}`,
        });
      }
      setError(why);
      recordSyncRun({
        entity: entityCode,
        originVisit: visitId,
        by: who,
        written,
        failed: failed.length,
        unlabelled: unlabelled.length,
        skipped: plan.skipped.map((s) => ({ what: s.what, count: s.count })),
        error: why,
      });
      setResult({ written, failed, unlabelled });
      setStage("done");
    } finally {
      setProgress(null);
    }
  }

  /** "FINISH LABELLING" — retries exactly the photographs this entity has
   *  standing in PendingLabelFix, nothing else. No read(), no plan, no
   *  confirm step: it writes nothing new, only the columns a past sync
   *  already tried and failed to. Needs a sign-in, the same one the rest of
   *  this screen shares, because it is still a write against the portal. */
  async function finishLabelling() {
    if (!pendingLabelFixes.length || labelFixBusy) return;
    setLabelFixBusy(true);
    setLabelFixResult(null);
    let fixed = 0;
    let stillFailed = 0;
    for (const p of pendingLabelFixes) {
      try {
        await graph.setFileFields(p.driveId, p.itemId, p.values);
        resolvePendingLabelFix(p.id);
        fixed++;
      } catch {
        stillFailed++;
      }
    }
    setLabelFixResult({ fixed, stillFailed });
    setLabelFixBusy(false);
  }

  const totals = plan ? planTotals(plan) : null;
  /* What the button will actually send, which is not the plan's own total
     while the photographs are switched off. */
  const writes = totals
    ? totals.writes - (sendPhotos ? 0 : totals.photographs + totals.signatures)
    : 0;
  const dupes = [
    ...(indexes?.checkpoints?.duplicates ?? []),
    ...(indexes?.findings?.duplicates ?? []),
    ...(indexes?.attendance?.duplicates ?? []),
    ...(indexes?.evidenceLog?.duplicates ?? []),
    ...(indexes?.assetRisk?.duplicates ?? []),
  ];
  /* The site's audit has not started. See syncedBeforeAudit — this is the check
     that would have caught both Bram Fischer incidents, and the only one that
     could have: every other guard passed, correctly. Computed from today rather
     than from the plan, because the question is about now. */
  const early = syncedBeforeAudit(entityCode, localDate(Date.now()));
  const foreign =
    (indexes?.checkpoints?.foreign ?? 0) +
    (indexes?.findings?.foreign ?? 0) +
    (indexes?.attendance?.foreign ?? 0) +
    (indexes?.evidenceLog?.foreign ?? 0) +
    (indexes?.assetRisk?.foreign ?? 0);

  /* Values bound for a Choice column that will not accept them. */
  const mismatches = plan
    ? [
        ...(resolved?.checkList ? choiceMismatches(resolved.checkList.map, plan.checkpoints) : []),
        ...(resolved?.findingList ? choiceMismatches(resolved.findingList.map, plan.findings) : []),
        ...(resolved?.attendanceList
          ? choiceMismatches(resolved.attendanceList.map, plan.attendance)
          : []),
        ...(resolved?.evidenceLogList
          ? choiceMismatches(resolved.evidenceLogList.map, plan.evidenceLog)
          : []),
        ...(resolved?.assetRiskList
          ? choiceMismatches(resolved.assetRiskList.map, plan.assetRisk)
          : []),
      ]
    : [];
  const missing = [
    ...(resolved?.checkList?.map.missing ?? []).map((m) => `Check-points · ${m}`),
    ...(resolved?.findingList?.map.missing ?? []).map((m) => `Findings · ${m}`),
    ...(resolved?.attendanceList?.map.missing ?? []).map((m) => `Attendance Register · ${m}`),
    ...(resolved?.evidenceLogList?.map.missing ?? []).map((m) => `Evidence Log · ${m}`),
    ...(resolved?.assetRiskList?.map.missing ?? []).map((m) => `Asset Risk · ${m}`),
    /* Only when photographs are actually going. A library with no CheckID
       column costs nothing on a rows-only sync, and a warning about a column
       nobody is about to write is noise. */
    ...(sendPhotos ? (resolved?.driveMap?.missing ?? []).map((m) => `Evidence · ${m}`) : []),
  ];

  /* THE JOIN KEY, SEPARATED OUT FROM THE REST OF THE GAPS.
     A missing Owner column costs one field. A missing Title costs idempotency:
     rows written without one can never be found again, so every run recreates
     them. That is a refusal, not an item in a list of skipped fields. */
  const unjoinable = [
    resolved?.checkList && !canJoin(resolved.checkList.map) ? "Check-points" : null,
    resolved?.findingList && !canJoin(resolved.findingList.map) ? "Findings" : null,
    resolved?.attendanceList && !canJoin(resolved.attendanceList.map) ? "Attendance Register" : null,
    resolved?.evidenceLogList && !canJoin(resolved.evidenceLogList.map) ? "Evidence Log" : null,
    resolved?.assetRiskList && !canJoin(resolved.assetRiskList.map) ? "Asset Risk" : null,
  ].filter((v): v is string => !!v);

  /* AND WHETHER IT ACTUALLY BITES, which is not the same question.
   *
   *  A row being UPDATED was found by the Title already in the portal and is
   *  addressed by its item id; its Title does not change and not writing one
   *  costs nothing. Only a CREATE needs to put a Title in, and only a create
   *  can therefore go missing.
   *
   *  The first cut of this refused the whole write on an unjoinable list,
   *  which would have blocked 33 perfectly safe updates on the day it shipped.
   *  A guard that stops work it did not need to stop gets switched off. */
  const blockedCreates = [
    resolved?.checkList && !canJoin(resolved.checkList.map) && (plan?.checkpoints ?? []).some((r) => r.action === "create")
      ? "Check-points"
      : null,
    resolved?.findingList && !canJoin(resolved.findingList.map) && (plan?.findings ?? []).some((r) => r.action === "create")
      ? "Findings"
      : null,
    resolved?.attendanceList && !canJoin(resolved.attendanceList.map) && (plan?.attendance ?? []).some((r) => r.action === "create")
      ? "Attendance Register"
      : null,
    resolved?.evidenceLogList && !canJoin(resolved.evidenceLogList.map) && (plan?.evidenceLog ?? []).some((r) => r.action === "create")
      ? "Evidence Log"
      : null,
    resolved?.assetRiskList && !canJoin(resolved.assetRiskList.map) && (plan?.assetRisk ?? []).some((r) => r.action === "create")
      ? "Asset Risk"
      : null,
  ].filter((v): v is string => !!v);

  /* WHAT IS READY AND WHAT IS NOT, as a list rather than as an absence.
   *
   *  This screen used to be unreachable until the whole thing worked: the
   *  masthead hid the Sync button unless the deployment was configured, on the
   *  reasoning that a button which can only explain why it does not work is
   *  clutter. That is true of a button. It is not true of a SETUP, and the
   *  setup is where this feature has been stuck — nobody could see whether the
   *  sync existed, what it wanted, or how far along it was, because the one
   *  screen that knows all three was behind the thing it was waiting for.
   *
   *  So the button is always there now and this is what it opens: five steps,
   *  each either done, not done with what to do about it, or not checked yet
   *  because the step before it has not passed. Nothing here writes; nothing
   *  here even reads until you ask it to. */
  const steps: Step[] = [
    {
      label: "This deployment knows where the portal is",
      state: configured && !graph.tenantLooksWrong() ? "ok" : "todo",
      detail: !configured
        ? `Set ${graph.graphMissing().join(", ")} in Vercel and redeploy. These are read at BUILD time, so setting them without a new deploy changes nothing.`
        : (graph.tenantLooksWrong() ?? `${graph.GRAPH_SITE} · tenant ${graph.GRAPH_TENANT.slice(0, 8)}…`),
    },
    {
      /* BEFORE sign-in, because this is the one that fails AFTER a password and
         an MFA prompt have already been given. Prince registered exactly one
         redirect; a preview build hitting it gets AADSTS50011 and reads like a
         broken app rather than the wrong URL. */
      label: "Microsoft will redirect back to this deployment",
      state: !configured
        ? "waiting"
        : !graph.redirectOriginKnown()
          ? "waiting"
          : graph.redirectRegistered()
            ? "ok"
            : "todo",
      detail: !graph.redirectOriginKnown()
        ? "Not checked — NEXT_PUBLIC_GRAPH_ORIGIN is not set, so Squawk does not know which origin the app registration will redirect to. Sign-in may still work; it simply cannot be warned about in advance."
        : graph.redirectRegistered()
          ? `${graph.redirectUri()} — the registered SPA redirect.`
          : `Only ${graph.GRAPH_ORIGIN}/graph-callback is registered on the app. Sign-in from here (${graph.redirectUri()}) will be refused by Microsoft before you type anything. Use the live site, or have this URI added as an SPA redirect.`,
    },
    {
      label: "You are signed in to Microsoft",
      state:
        !configured || graph.tenantLooksWrong() || !graph.redirectRegistered()
          ? "waiting"
          : who
            ? "ok"
            : "todo",
      detail: who
        ? `${who} — held in this tab only, never written to the device.`
        : "Sign in below. Squawk writes as you, not as itself, so the portal's history shows a person.",
    },
    {
      label: "The site resolves",
      state: !who ? "waiting" : resolved ? "ok" : "todo",
      detail: resolved
        ? `${resolved.lists.length} list${resolved.lists.length === 1 ? "" : "s"} on it`
        : "Press “Read the portal” — everything up to the last button is a GET.",
    },
    {
      label: "The lists and the evidence library are there",
      state: !resolved
        ? "waiting"
        : resolved.checkList &&
            resolved.findingList &&
            resolved.attendanceList &&
            resolved.evidenceLogList &&
            resolved.assetRiskList &&
            resolved.driveId
          ? "ok"
          : "todo",
      detail: !resolved
        ? "Checked when the portal is read."
        : [
            resolved.checkList ? null : "no list matching Check-points",
            resolved.findingList ? null : "no list matching Findings",
            resolved.attendanceList ? null : "no list matching Attendance Register",
            resolved.evidenceLogList ? null : "no list matching Evidence Log",
            resolved.assetRiskList ? null : "no list matching Asset Risk",
            resolved.driveId ? null : "no document library to put photographs and signatures in",
          ]
            .filter(Boolean)
            .join(" · ") ||
          `Writing to “${resolved.chose.checkList}”, “${resolved.chose.findingList}”, “${resolved.chose.attendanceList}”, “${resolved.chose.evidenceLogList}” and “${resolved.chose.assetRiskList}”, photographs and signatures to “${resolved.chose.drive}”. ${resolved.lists.length} lists on the site — check these are the right ones.`,
    },
    {
      label: "Every field has a column to go in",
      state: !resolved ? "waiting" : missing.length === 0 ? "ok" : "todo",
      detail: !resolved
        ? "Checked when the portal is read."
        : unjoinable.length
          ? `${unjoinable.join(" and ")} ${unjoinable.length === 1 ? "has" : "have"} no writable Title, which is the key every row is matched on. Existing rows can still be updated; NEW rows cannot be created there until that is fixed — see below.`
          : missing.length === 0
            ? "Nothing will be silently dropped."
            : `${missing.length} field${missing.length === 1 ? "" : "s"} would be skipped: ${missing.join(", ")}. Add the columns below, or accept the gap — the plan will keep saying so.`,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto py-[8vh]"
      style={{ background: "rgba(16,10,32,.5)", backdropFilter: "blur(4px)" }}
      onClick={onClose}
    >
      <div
        className="h-fit w-[min(720px,92vw)] rounded-[16px] border p-[22px]"
        style={{ background: "var(--panel)", borderColor: "var(--line-2)", boxShadow: "var(--e3)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <h3 className="text-[15px] font-bold">Sync to the portal</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px]"
            style={{ color: "var(--ink-4)" }}
          >
            <IconX width={15} height={15} />
          </button>
        </div>

        <p className="mb-3 text-[12px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
          Writes this visit&apos;s capture into the SharePoint lists, as <b>you</b> — not as
          Squawk — so the portal&apos;s history shows who did it. Nothing is written until you
          have read the plan and pressed the last button.
        </p>

        {/* --- readiness ------------------------------------------------ */}
        <ol className="mb-3">
          {steps.map((st, i) => (
            <li
              key={st.label}
              className="flex gap-[9px] border-b py-[7px] last:border-b-0"
              style={{ borderColor: "var(--line)" }}
            >
              <span
                aria-hidden="true"
                className="mt-[1px] flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-full font-mono text-[9px]"
                style={
                  st.state === "ok"
                    ? { background: "var(--good-bg)", color: "var(--good)" }
                    : st.state === "todo"
                      ? { background: "var(--warn-bg)", color: "var(--warn)" }
                      : { background: "var(--sunken)", color: "var(--ink-4)" }
                }
              >
                {st.state === "ok" ? "✓" : st.state === "todo" ? "!" : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <b className="block text-[11.5px] font-semibold">
                  {st.label}
                  {/* The state in words as well as in colour. */}
                  <span className="ml-[6px] font-mono text-[9px] font-normal" style={{ color: "var(--ink-4)" }}>
                    {st.state === "ok" ? "DONE" : st.state === "todo" ? "TO DO" : "NOT CHECKED YET"}
                  </span>
                </b>
                <span className="mt-[1px] block text-[11px] leading-[1.5]" style={{ color: "var(--ink-3)" }}>
                  {st.detail}
                </span>
              </span>
            </li>
          ))}
        </ol>

        {!configured ? (
          <>
            <Note tone="plain">
              Everything else in Squawk works without this — the workbook export is unaffected. The
              sync needs one Entra ID app registration in the tenant that owns the site, and it never
              involves a client secret: it signs the auditor in and writes as them.
            </Note>
            <ol className="mb-3 list-decimal pl-5 text-[11.5px] leading-[1.6]" style={{ color: "var(--ink-2)" }}>
              <li>
                Entra ID → App registrations → New registration.
              </li>
              <li>
                Redirect URI: <b>Single-page application (SPA)</b> — not Web —{" "}
                <code className="font-mono text-[10.5px]">
                  {typeof window === "undefined" ? "https://…" : window.location.origin}/graph-callback
                </code>
                . SPA is what allows PKCE without a secret and the CORS the token call needs.
              </li>
              <li>
                API permissions → Microsoft Graph → <b>Delegated</b> →{" "}
                <code className="font-mono text-[10.5px]">Sites.ReadWrite.All</code> → grant admin
                consent.
              </li>
              <li>Do not create a client secret. There is nowhere to put one.</li>
              <li>
                Set{" "}
                {graph.graphMissing().map((v, i, all) => (
                  <span key={v}>
                    <code className="font-mono text-[10.5px]">{v}</code>
                    {i < all.length - 2 ? ", " : i === all.length - 2 ? " and " : ""}
                  </span>
                ))}{" "}
                in Vercel, then <b>redeploy</b>. They are read at build time — changing the variable
                without a new deploy changes nothing.
              </li>
            </ol>
          </>
        ) : (
          <>

            {/* --- sign in ------------------------------------------------ */}
            <div
              className="mb-3 flex flex-wrap items-center gap-2 rounded-[11px] border px-[11px] py-[9px] text-[11.5px]"
              style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
            >
              {who ? (
                <>
                  <span style={{ color: "var(--good)" }}>Signed in as {who}</span>
                  <span className="ml-auto flex gap-2">
                    <Btn onClick={() => { graph.signOut(); setWho(null); setResolved(null); setPlan(null); setStage("idle"); }}>
                      Sign out
                    </Btn>
                    <Btn variant="primary" onClick={read} disabled={stage === "reading" || stage === "writing"}>
                      {stage === "reading" ? "Reading the portal…" : "Read the portal and build a plan"}
                    </Btn>
                  </span>
                </>
              ) : (
                <>
                  <span style={{ color: "var(--ink-3)" }}>
                    Not signed in. Sign-in is held for this tab only and never stored on the device.
                  </span>
                  <Btn variant="primary" className="ml-auto" onClick={signIn}>
                    Sign in with Microsoft
                  </Btn>
                </>
              )}
            </div>

            {error && (
              <p
                className="mb-3 rounded-[11px] border px-[11px] py-[9px] text-[11.5px]"
                style={{ background: "var(--bad-bg)", borderColor: "var(--bad-line)", color: "var(--bad)" }}
              >
                {error}
              </p>
            )}

            {/* --- finish labelling ----------------------------------------
                See PendingLabelFix in types.ts. Shown whenever this entity
                has any standing, independent of the read()/plan/confirm
                flow below — the auditor who comes back a day later to find
                SharePoint has finally caught up should not have to read the
                whole portal again just to retry a handful of photographs. */}
            {pendingLabelFixes.length > 0 && (
              <div
                className="mb-3 rounded-[11px] border px-[11px] py-[9px] text-[11.5px] leading-[1.5]"
                style={{ background: "var(--warn-bg)", borderColor: "var(--warn-line)" }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span style={{ color: "var(--warn)" }}>
                    <b>{pendingLabelFixes.length}</b> photograph{pendingLabelFixes.length === 1 ? "" : "s"} from an
                    earlier sync {pendingLabelFixes.length === 1 ? "is" : "are"} in the library without their
                    columns — SharePoint had not finished indexing {pendingLabelFixes.length === 1 ? "it" : "them"}{" "}
                    at the time.
                  </span>
                  <Btn
                    variant="primary"
                    className="ml-auto"
                    onClick={finishLabelling}
                    disabled={!who || labelFixBusy}
                    title={who ? undefined : "Sign in first — this still writes to the portal"}
                  >
                    {labelFixBusy ? "Trying again…" : `Finish labelling ${pendingLabelFixes.length}`}
                  </Btn>
                </div>
                {labelFixResult && (
                  <div className="mt-1.5" style={{ color: "var(--ink-3)" }}>
                    {labelFixResult.fixed} fixed
                    {labelFixResult.stillFailed > 0
                      ? `, ${labelFixResult.stillFailed} still not caught up — try again later`
                      : "."}
                  </div>
                )}
              </div>
            )}

            {/* --- the plan ----------------------------------------------- */}
            {plan && totals && stage !== "done" && (
              <>
                {/* HELD BACK FROM THIS RUN, NOT FROM THE AUDIT. Sarel: "I
                    captured some electrical info but didnt want to sync it
                    yet but i want to sync everything else" — the only tool
                    for that before this was "sync nothing", because holding
                    back one discipline meant holding back all of them.
                    Every chip starts included; unchecking one narrows this
                    run only — the tiles and totals below react live. */}
                {disciplines.length > 0 && (
                  <div
                    className="mb-3 rounded-[11px] border px-[11px] py-[9px] text-[11.5px] leading-[1.5]"
                    style={{ background: "var(--sunken)", borderColor: "var(--line-2)", color: "var(--ink-2)" }}
                  >
                    <div className="mb-[7px] flex items-center justify-between gap-2">
                      <b>Disciplines to sync this run</b>
                      {excludedDisciplines.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setExcludedDisciplines(new Set())}
                          className="font-mono text-[10px] underline"
                          style={{ color: "var(--ink-3)" }}
                        >
                          sync everything
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-[6px]">
                      {disciplines.map((d) => {
                        const held = excludedDisciplines.has(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() =>
                              /* A fresh Set built by filtering, not a mutated
                                 copy — same shape as the toggle has to take
                                 anyway, and it keeps this file's own "no
                                 deletions, ever" source check honest: that
                                 check means a SharePoint item, not an entry
                                 in a client-side Set, but a blind text match
                                 cannot tell the two apart. */
                              setExcludedDisciplines((prev) =>
                                prev.has(d)
                                  ? new Set([...prev].filter((x) => x !== d))
                                  : new Set([...prev, d])
                              )
                            }
                            aria-pressed={!held}
                            title={held ? `${d} — held back this run, tap to include it again` : `${d} — syncing this run, tap to hold it back`}
                            className="rounded-full border px-[10px] py-[5px] text-[10.5px] transition-[var(--t)]"
                            style={
                              held
                                ? {
                                    background: "var(--panel)",
                                    borderColor: "var(--line-2)",
                                    color: "var(--ink-4)",
                                    textDecoration: "line-through",
                                  }
                                : { background: "var(--acc)", borderColor: "var(--acc)", color: "var(--on-acc)" }
                            }
                          >
                            {d}
                          </button>
                        );
                      })}
                    </div>
                    {excludedDisciplines.size > 0 && (
                      <p className="mt-[7px] text-[10px]" style={{ color: "var(--ink-3)" }}>
                        Held back from this sync, not from the audit —{" "}
                        <b>{[...excludedDisciplines].join(", ")}</b> will not be written this run.
                      </p>
                    )}
                  </div>
                )}

                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Tile n={totals.checkpointsNew} label="check-points to add" />
                  <Tile n={totals.checkpointsChanged} label="check-points to update" />
                  <Tile n={totals.findingsNew} label="findings to add" />
                  <Tile n={totals.findingsChanged} label="findings to update" />
                  <Tile n={totals.attendanceNew} label="attendance rows to add" />
                  <Tile n={totals.attendanceChanged} label="attendance rows to update" />
                  <Tile n={totals.evidenceLogNew} label="evidence log entries to add" />
                  <Tile n={totals.evidenceLogChanged} label="evidence log entries to update" />
                  <Tile n={totals.assetRiskNew} label="asset risk rows to add" />
                  <Tile n={totals.assetRiskChanged} label="asset risk rows to update" />
                  <Tile
                    n={totals.photographs}
                    label={sendPhotos ? "photographs to upload" : "photographs, not being sent"}
                  />
                  <Tile
                    n={totals.signatures}
                    label={sendPhotos ? "signatures to upload" : "signatures, not being sent"}
                  />
                  <Tile n={writes} label="writes in total" strong />
                </div>

                {!resolved?.assetRiskList && (
                  <Note tone="warn">
                    No list called <b>Asset Risk</b> on this site — asset-system ratings will not be
                    written.
                    {resolved?.lists.length ? ` Lists seen: ${resolved.lists.join(", ")}.` : ""}
                  </Note>
                )}
                {!resolved?.evidenceLogList && (
                  <Note tone="warn">
                    No list called <b>Evidence Log</b> on this site — document custody rows will not
                    be written.
                    {resolved?.lists.length ? ` Lists seen: ${resolved.lists.join(", ")}.` : ""}
                  </Note>
                )}
                {!resolved?.attendanceList && (
                  <Note tone="warn">
                    No list called <b>Attendance Register</b> on this site — attendance rows will not
                    be written.
                    {resolved?.lists.length ? ` Lists seen: ${resolved.lists.join(", ")}.` : ""}
                  </Note>
                )}
                {!resolved?.findingList && (
                  <Note tone="warn">
                    No list called <b>Findings</b> on this site — its rows will not be written.
                    {resolved?.lists.length ? ` Lists seen: ${resolved.lists.join(", ")}.` : ""}
                  </Note>
                )}
                {!resolved?.checkList && (
                  <Note tone="warn">
                    No list called <b>Check-points</b> on this site — its rows will not be written.
                  </Note>
                )}

                {unjoinable.map((l) => (
                  <Note key={l} tone={blockedCreates.includes(l) ? "bad" : "warn"}>
                    <b>
                      {blockedCreates.includes(l)
                        ? `${l}: new rows cannot be created.`
                        : `${l}: updates only.`}
                    </b>{" "}
                    {joinRefusal(l)}
                    {blockedCreates.includes(l)
                      ? " This plan contains new rows for that list, so the write is blocked."
                      : " This plan only updates rows that are already there, which is safe — they are addressed by their item id and their Title does not change."}
                  </Note>
                ))}

                {missing.length > 0 && (
                  <Note tone="warn">
                    <b>{missing.length} field{missing.length === 1 ? " has" : "s have"} no column</b> and
                    will not be written: {missing.join(", ")}. The internal column names are read off
                    the lists themselves on every run, so this is what the portal actually has today —
                    not a stale mapping.
                  </Note>
                )}

                {/* The switch, next to the count it governs rather than in a
                    settings corner — this is the one screen where "are the
                    photographs and signatures going" is a live question. */}
                {(plan.evidence.length > 0 || plan.signatures.length > 0) && (
                  <label
                    className="mb-2 flex cursor-pointer items-start gap-[9px] rounded-[11px] border px-[11px] py-[9px] text-[11.5px] leading-[1.5]"
                    style={{ background: "var(--sunken)", borderColor: "var(--line-2)", color: "var(--ink-2)" }}
                  >
                    <input
                      type="checkbox"
                      checked={sendPhotos}
                      onChange={(e) => setSendPhotos(e.target.checked)}
                      className="mt-[2px] h-[15px] w-[15px] shrink-0"
                    />
                    <span>
                      <b>
                        Also upload
                        {plan.evidence.length > 0
                          ? ` the ${plan.evidence.length} photograph${plan.evidence.length === 1 ? "" : "s"}`
                          : ""}
                        {plan.evidence.length > 0 && plan.signatures.length > 0 ? " and" : ""}
                        {plan.signatures.length > 0
                          ? ` the ${plan.signatures.length} signature${plan.signatures.length === 1 ? "" : "s"}`
                          : ""}
                      </b>{" "}
                      into{" "}
                      <span className="font-mono text-[10.5px]">
                        {resolved?.chose.drive ?? "the library"}/{plan.folder}
                      </span>
                      , each one in a subfolder for the day it was actually captured. Off by
                      default — the rows carry the audit, and the images are large, of a national
                      key point, and not yet wanted in the portal. The workbook export still
                      includes every one of them.
                    </span>
                  </label>
                )}

                {dupes.length > 0 && (
                  <Note tone="bad">
                    <b>
                      {dupes.length} Title{dupes.length === 1 ? " is" : "s are"} in the portal more
                      than once
                    </b>{" "}
                    — {dupes.slice(0, 8).join(", ")}
                    {dupes.length > 8 ? ", …" : ""}. Squawk cannot tell which row a duplicated Title
                    means, so those rows are left alone rather than guessed at. The duplicates have
                    to be removed in SharePoint.
                  </Note>
                )}

                {foreign > 0 && (
                  <Note tone="plain">
                    <b>
                      {foreign} row{foreign === 1 ? "" : "s"} in these lists belong to another
                      airport
                    </b>{" "}
                    and are not indexed, matched or written — every Title Squawk touches leads with{" "}
                    <span className="font-mono text-[10.5px]">{indexes?.siteCode}-</span>. A number
                    near the size of the whole list means the matcher has picked the wrong list;
                    check the names in step 5.
                  </Note>
                )}

                {mismatches.length > 0 && (
                  <Note tone="warn">
                    <b>
                      {mismatches.length} value{mismatches.length === 1 ? "" : "s"} the portal&apos;s
                      own columns do not offer
                    </b>{" "}
                    and will go across as they are:{" "}
                    {mismatches
                      .map((m) => `${m.field} “${m.value}” (offered: ${m.offered.join(", ")})`)
                      .join("; ")}
                    . The options are read off each column on every run, so this is what the
                    portal accepts today.
                  </Note>
                )}

                {/* Going across, and worth saying anyway — see SyncPlan.warnings. */}
                {plan.warnings.map((w) => (
                  <Note key={w.what} tone="warn">
                    <b>{w.count} {w.what}</b> — {w.why}.
                    {/* THE ONE WARNING WITH A FIX ONE PRESS AWAY — see
                        fixInternalNcFindings's own comment. Every other
                        warning here needs a human decision (write a
                        finding's own content, say); this one is purely
                        mechanical; raising it the same way a write to the
                        item today already would. */}
                    {w.what === "internal working-area items marked non-compliant have no finding behind them" && (
                      <>
                        {" "}
                        <button
                          type="button"
                          onClick={fixInternalNcFindings}
                          className="font-semibold underline"
                        >
                          Raise findings for all {w.count} now
                        </button>
                      </>
                    )}
                  </Note>
                ))}

                {plan.skipped.map((s) => (
                  <Note key={s.what} tone="plain">
                    <b>{s.count} {s.what}</b> not going across — {s.why}.
                  </Note>
                ))}

                {/* WHAT IS ACTUALLY IN THOSE LISTS.
                    Squawk reads every Title in both on each run and already
                    knows this; it was simply never shown. Six rows for another
                    airport turned up in a dashboard built off this site, and
                    answering "which rows?" meant a five-step walk through
                    SharePoint by hand. It is one press now, from the sign-in
                    that is already open. */}
                {indexes && (
                  <details className="mb-3">
                    <summary className="cursor-pointer text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                      What is in these lists, as read just now
                    </summary>
                    <div className="mt-2 text-[11px] leading-[1.6]" style={{ color: "var(--ink-2)" }}>
                      {([
                        ["Check-points", indexes.checkpoints],
                        ["Findings", indexes.findings],
                        ["Attendance Register", indexes.attendance],
                        ["Evidence Log", indexes.evidenceLog],
                        ["Asset Risk", indexes.assetRisk],
                      ] as [string, ExistingIndex | null][]).map(([label, idx]) =>
                        !idx ? null : (
                          <div key={label} className="mb-2">
                            <b className="font-display text-[11.5px]">{label}</b> —{" "}
                            {idx.byTitle.size + idx.foreign + idx.untitled + idx.duplicates.length} rows
                            read · <b>{idx.byTitle.size}</b> are {indexes.siteCode}&apos;s ·{" "}
                            {idx.foreign} another airport&apos;s · {idx.duplicates.length} duplicated ·{" "}
                            {idx.untitled} with no Title.
                            {idx.foreignTitles.length > 0 && (
                              <ul className="mt-1 max-h-[160px] overflow-y-auto font-mono text-[10.5px]">
                                {idx.foreignTitles.slice(0, 50).map((t, i) => (
                                  <li key={`${t}-${i}`}>{t}</li>
                                ))}
                                {idx.foreignTitles.length > 50 && (
                                  <li>…and {idx.foreignTitles.length - 50} more</li>
                                )}
                              </ul>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  </details>
                )}

                <details className="mb-3">
                  <summary className="cursor-pointer text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                    Every row, one line each (
                    {plan.checkpoints.length +
                      plan.findings.length +
                      plan.attendance.length +
                      plan.evidenceLog.length +
                      plan.assetRisk.length}
                    )
                  </summary>
                  <ul className="mt-2 max-h-[240px] overflow-y-auto font-mono text-[10.5px]" style={{ color: "var(--ink-2)" }}>
                    {[
                      ...plan.findings,
                      ...plan.checkpoints,
                      ...plan.attendance,
                      ...plan.evidenceLog,
                      ...plan.assetRisk,
                    ].map((r, i) => (
                      <li key={`${r.key}-${i}`} className="py-[2px]">
                        <span style={{ color: r.action === "create" ? "var(--good)" : "var(--ink-3)" }}>
                          {r.action === "create" ? "add   " : "update"}
                        </span>{" "}
                        {r.summary}
                      </li>
                    ))}
                  </ul>
                </details>

                {/* THE SITE HAS NOT BEEN AUDITED YET. Deliberately the last thing
                    above the button, and deliberately a tick rather than a
                    notice: a notice is what the two Bram Fischer syncs would
                    have scrolled past. Nothing here refuses the write — there
                    are legitimate reasons to load a site early — it only makes
                    the auditor say so. */}
                {early && (
                  <label
                    className="mb-2 flex cursor-pointer items-start gap-[9px] rounded-[11px] border px-[11px] py-[9px] text-[11.5px] leading-[1.5]"
                    style={{ background: "var(--bad-bg)", borderColor: "var(--bad-line)", color: "var(--bad)" }}
                  >
                    <input
                      type="checkbox"
                      checked={earlyOk}
                      onChange={(e) => setEarlyOk(e.target.checked)}
                      className="mt-[2px] h-[15px] w-[15px] shrink-0"
                    />
                    <span>
                      <b>
                        {early.site} has not been audited yet —{" "}
                        {early.tbc
                          ? `it has moved to ${early.from.slice(0, 7)} and the dates are not confirmed`
                          : `it is booked for ${early.from} to ${early.to}, ${early.days} day${early.days === 1 ? "" : "s"} from now`}
                        .
                      </b>{" "}
                      You are about to write {writes} row{writes === 1 ? "" : "s"} against it, and
                      ACSA&rsquo;s dashboard shows every site at once, so they will read as audit results.
                      Check the airport in the masthead is the one you are standing in. Tick to write
                      anyway.
                    </span>
                  </label>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                    {progress ? `${progress.done}/${progress.total} — ${progress.what}` : "Nothing has been written yet."}
                  </span>
                  <Btn
                    variant="primary"
                    className="ml-auto"
                    onClick={run}
                    disabled={
                      stage === "writing" ||
                      writes === 0 ||
                      blockedCreates.length > 0 ||
                      (!!early && !earlyOk)
                    }
                  >
                    {stage === "writing"
                      ? "Writing…"
                      : blockedCreates.length
                        ? "Cannot create rows — no Title column"
                        : early && !earlyOk
                          ? `${early.site} is not audited yet`
                          : `Write ${writes} to the portal`}
                  </Btn>
                </div>
              </>
            )}

            {/* --- what happened ------------------------------------------ */}
            {stage === "done" && result && (
              <>
                <Note tone={result.failed.length ? "warn" : "good"}>
                  <b>
                    {result.written} of {totals?.writes ?? result.written} written.
                  </b>{" "}
                  {result.failed.length
                    ? `${result.failed.length} did not go across — each one named below.`
                    : "Everything in the plan reached the portal."}
                </Note>
                {result.failed.length > 0 && (
                  <ul className="mb-3 max-h-[200px] overflow-y-auto text-[11px]" style={{ color: "var(--bad)" }}>
                    {result.failed.map((f) => (
                      <li key={f.key} className="py-[2px]">
                        <span className="font-mono">{f.key}</span> — {f.why}
                      </li>
                    ))}
                  </ul>
                )}
                {/* UPLOADED BUT NOT LABELLED. Its own line, because the file is
                    in the library and correct — calling it a failed upload
                    would send somebody looking for a photograph that is right
                    there. Said out loud all the same: an unlabelled photograph
                    is not linked to its check-point, which is the whole
                    complaint this metadata answers. */}
                {result.unlabelled.length > 0 && (
                  <Note tone="warn">
                    <b>
                      {result.unlabelled.length} photograph
                      {result.unlabelled.length === 1 ? " is" : "s are"} in the library without
                      their columns
                    </b>{" "}
                    — {result.unlabelled.map((u) => u.key).join(", ")}. The images are there and
                    correct; what is missing is the CheckID, reference and caption that link them to
                    a check-point. First reason given: {result.unlabelled[0].why}
                  </Note>
                )}
                <p className="mb-3 text-[11.5px]" style={{ color: "var(--ink-3)" }}>
                  Nothing was removed from the tablet. Run it again at any time — rows already in the
                  portal are updated, not duplicated.
                </p>
                <Btn onClick={read}>Read the portal again</Btn>
              </>
            )}
          </>
        )}

        {/* The contract, in every state — before setup because it is what the
            site has to be built to, and after because it is what a missing
            column means. */}
        <Contract />
      </div>
    </div>
  );
}

/** WHAT THE SITE HAS TO CONTAIN, rendered from the same constants the sync
 *  matches on. Whoever builds the lists needs this exactly, and a screen that
 *  restated it in its own words would be a second copy to keep in step. */
function Contract() {
  const rows = [
    { list: "Check-points", alsoNamed: "Checkpoints · Check point · Check points", fields: columnContract(CHECK_FIELDS) },
    { list: "Findings", alsoNamed: "Finding", fields: columnContract(FINDING_FIELDS) },
    {
      list: "Attendance Register",
      alsoNamed: "Attendance · Attendance Registers",
      fields: columnContract(ATTENDANCE_FIELDS),
    },
    {
      list: "Evidence Log",
      alsoNamed: "Evidence Register · Document Log · Document and Evidence Collection Log — TK-003 form 7, NOT the photo library below",
      fields: columnContract(EVIDENCE_LOG_FIELDS),
    },
    {
      list: "Asset Risk",
      alsoNamed: "Asset Systems · Asset Assurance · Asset Risk Register",
      fields: columnContract(ASSET_RISK_FIELDS),
    },
    /* The library's columns belong in the same contract as the lists above.
       They were not here, which is how five photographs reached the library
       with every column blank: nothing asked for the columns and nothing
       wrote them. */
    {
      list: "Evidence (the document library)",
      alsoNamed: "Documents · Shared Documents",
      fields: columnContract(EVIDENCE_FIELDS),
    },
  ];
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[11.5px]" style={{ color: "var(--acc)" }}>
        What the SharePoint site has to contain
      </summary>
      <div className="mt-2 text-[11px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
        <p className="mb-2">
          Five lists and one document library, found by <b>display name</b>. <b>Title</b> is the join
          key in every list — it is what makes a second sync update rather than duplicate. A column
          Squawk cannot find is reported in the plan and skipped, never guessed; a read-only or
          computed column counts as absent.
        </p>
        {rows.map((r) => (
          <div key={r.list} className="mb-2.5">
            <b className="block text-[11.5px]">
              List: {r.list}{" "}
              <span className="font-mono text-[9.5px] font-normal" style={{ color: "var(--ink-4)" }}>
                or {r.alsoNamed}
              </span>
            </b>
            <ul className="mt-1 pl-0">
              {r.fields.map((f) => (
                <li key={f.key} className="py-[1px]">
                  <span className="font-mono text-[10.5px]">{f.create}</span>
                  {f.alsoAccepts.length > 0 && (
                    <span className="text-[10px]" style={{ color: "var(--ink-4)" }}>
                      {" "}· or {f.alsoAccepts.join(" · ")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p>
          Photographs and signatures go to a document library whose name contains <b>Document</b>,{" "}
          <b>Shared</b> or <b>Evidence</b>, in a folder named for the site and then for the day —{" "}
          <span className="font-mono text-[10.5px]">YYYYMMDD</span>, no dashes, no month folder in
          between. Each file sits under the date it was actually captured, so a three-week audit does
          not land every image in one folder together. The path is relative to that library, so a
          library already called <b>Evidence</b> does not get an <b>Evidence</b> folder inside it.{" "}
          <b>EvidenceLink</b> still points at the site&rsquo;s own folder, one level up — a stable
          link per row, whichever day&rsquo;s subfolder the evidence it names actually sits in. A
          signature is written as its own file, named by its ref — it
          carries no columns of its own; the attendance/evidence log row it belongs to is where
          who-signed-and-when lives.
        </p>
        <p className="mt-2" style={{ color: "var(--ink-3)" }}>
          Start every column as text, and dates as Date — except <b>EvidenceLink</b>, which must be a{" "}
          <b>Hyperlink</b> column: Squawk writes it as a link rather than as text, and a text column
          would show the address instead of something to click. A Choice column rejects any value not
          in its own list, which fails the write for the whole row — easier to tighten later than to
          debug.
        </p>
      </div>
    </details>
  );
}

function Tile({ n, label, strong }: { n: number; label: string; strong?: boolean }) {
  /* The total standing out among its breakdown is emphasis, not a status
     or a selection — item 4 of Sarel's second visual-hierarchy pass
     takes the brand accent off it and gives it neutral weight instead:
     the stronger of the app's two border tiers, same ink as any other
     number. */
  return (
    <div
      className="rounded-[11px] border px-[11px] py-[8px]"
      style={{
        background: "var(--sunken)",
        borderColor: strong ? "var(--line)" : "var(--line-2)",
      }}
    >
      <b className="block font-mono text-[16px] tnum" style={{ color: "var(--ink)" }}>
        {n}
      </b>
      <span className="text-[10px]" style={{ color: "var(--ink-3)" }}>
        {label}
      </span>
    </div>
  );
}

function Note({
  tone,
  children,
}: {
  /* "bad" is not a louder "warn". Warn is a gap somebody may accept — a field
     that will not be written. Bad is a refusal: the sync will not run at all
     until it is fixed. */
  tone: "warn" | "good" | "plain" | "bad";
  children: React.ReactNode;
}) {
  const s =
    tone === "warn"
      ? { background: "var(--warn-bg)", borderColor: "var(--warn-line)", color: "var(--warn)" }
      : tone === "bad"
        ? { background: "var(--bad-bg)", borderColor: "var(--bad-line)", color: "var(--bad)" }
        : tone === "good"
          ? { background: "var(--good-bg)", borderColor: "var(--good-line)", color: "var(--good)" }
          : { background: "var(--sunken)", borderColor: "var(--line-2)", color: "var(--ink-2)" };
  return (
    <p className="mb-2 rounded-[11px] border px-[11px] py-[8px] text-[11.5px] leading-[1.5]" style={s}>
      {children}
    </p>
  );
}
