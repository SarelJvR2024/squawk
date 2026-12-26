"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useStore,
  checksAt,
  priorFindingsAt,
  useResponses,
  useAttendanceRegisters,
  useEntityCode,
  useEvidenceItems,
  useIncidentReports,
  useInterviewDays,
  usePpeChecks,
  useSafetyFindings,
  useSiteAccessLogs,
  useSiteDays,
  useSystems,
  useToolboxTalks,
  useVerifications,
  useAdhoc,
  useVisitFindings,
  useVisitHazards,
  useVisitId,
} from "@/lib/store";
import { loadAnswers } from "@/lib/answers";
import { allAuditsWorkbook, auditParts } from "@/lib/exportAll";
import { assist, combineContext, useAssistAvailable } from "@/lib/assist";
import { formatBytes, isStoragePersisted, photoBudget } from "@/lib/media";
import { fullPhotoBlob } from "@/lib/recordimage";
import { buildPhotoZip, photoFilename, type PhotoFile } from "@/lib/photos";
import { portalIdFor } from "@/lib/sites";
import {
  aboutSheet,
  attendanceSheet,
  attendanceRegisterSheet,
  closureSheet,
  evidenceLogSheet,
  evidenceRequestSheet,
  exportFilename,
  findingsSheet,
  hazardsSheet,
  fullWorkbook,
  incidentSheet,
  interviewsSheet,
  isfSheet,
  photographsSheet,
  ppeSheet,
  registerSheet,
  siteAccessSheet,
  summarySheet,
  systemsSheet,
  toolboxTalkSheet,
  type ExportInput,
} from "@/lib/exports";
import { downloadBytes, downloadText, downloadWorkbook, toCsv, type Sheet } from "@/lib/xlsx";
import { useShared } from "@/lib/shared";
import { Btn } from "@/components/ui/primitives";
import SharedPanel from "@/components/SharedPanel";
import TeamMerge from "@/components/TeamMerge";
import ImportPackPanel from "@/components/ImportPackPanel";
import { IconDownload, IconX } from "@/components/ui/icons";

type Kind =
  | "full"
  | "register"
  | "systems"
  | "findings"
  | "hazards"
  | "closure"
  | "evidence"
  | "isf"
  | "interviews"
  | "attendance"
  | "attendanceregister"
  | "ppe"
  | "siteaccess"
  | "toolboxtalk"
  | "incident"
  | "evidencelog"
  | "summary"
  | "photographs";

const OPTIONS: { kind: Kind; title: string; blurb: string }[] = [
  {
    kind: "full",
    title: "Everything",
    blurb:
      "Nineteen sheets: a cover note explaining what a blank cell means, the summary, the register, the asset-system ratings, the findings, the hazards, the closure position, what the walk found, the evidence request, safety (ISF), interviews, attendance (legacy), the attendance register, PPE checks, site access, toolbox talks, incidents, the evidence log and the photograph index.",
  },
  {
    kind: "register",
    title: "Register",
    blurb:
      "One row per check-point in the shape the workbook already has, with this visit's capture alongside it. This is the sheet that goes back to ACSA.",
  },
  {
    kind: "systems",
    title: "Asset systems",
    blurb:
      "One row per asset system with the band the group agreed, the treatment strategy that follows from the cell, every root cause and every mitigation action. A system nobody rated is a row that says so — it is the gap, not an absence of risk.",
  },
  {
    kind: "findings",
    title: "Findings",
    blurb:
      "Every finding with its agreed rating, band and strategy, its owner and due date. Suggested ratings the team has not agreed are kept in their own column.",
  },
  {
    kind: "hazards",
    title: "Hazards",
    blurb:
      "What the findings expose, rated as events, carrying both rating instruments in their own columns. ACSA's ERM scale has not been supplied, so those columns say so rather than reading blank.",
  },
  {
    kind: "closure",
    title: "Closure",
    blurb:
      "This site's open 2025 findings, what was verified this visit, and the coverage guard where no current check covers the asset system.",
  },
  {
    kind: "evidence",
    title: "Evidence request",
    blurb:
      "One row per record asked for — the list that leaves the room at the end of a workshop for ACSA to action.",
  },
  {
    kind: "isf",
    title: "Safety (ISF)",
    blurb:
      "Every Immediate Safety Finding raised this visit — when it was raised, notified and written up, and when it closed.",
  },
  {
    kind: "interviews",
    title: "Interviews",
    blurb: "Every person interviewed this visit, by day, with who signed and when.",
  },
  {
    kind: "attendance",
    title: "Attendance (legacy)",
    blurb:
      "Every person on site this visit, by day — organisation, role, time on site, where they worked and what they did, with who signed and when. Kept for any day captured before 3 October 2026; the live register below replaced it.",
  },
  {
    kind: "attendanceregister",
    title: "Attendance register",
    blurb:
      "Every attendance register created this visit — date, time, location and purpose of the meeting, and who attended with their contact details and signature.",
  },
  {
    kind: "ppe",
    title: "PPE checks",
    blurb:
      "Every person PPE-checked this visit — hi-vis, safety footwear and hearing protection where the area called for it — with who signed and when.",
  },
  {
    kind: "siteaccess",
    title: "Site access",
    blurb:
      "Every area visited this visit — where, why, who escorted the team in, and who went from ACSA and from TPJV.",
  },
  {
    kind: "toolboxtalk",
    title: "Toolbox talks",
    blurb: "Every toolbox talk this visit — topic, facilitator, location and who attended and signed.",
  },
  {
    kind: "incident",
    title: "Incidents",
    blurb:
      "Every incident or near miss reported this visit, built against Annexure 1 of the OHS Act — who was affected, who investigated, and who signed it off.",
  },
  {
    kind: "evidencelog",
    title: "Evidence log",
    blurb:
      "Every document requested or handed over this visit — who from, who collected it, whether TPJV holds the original, and who signed for it.",
  },
  {
    kind: "summary",
    title: "Summary",
    blurb: "Progress and findings by discipline. One page, for the out-brief.",
  },
  {
    kind: "photographs",
    title: "Photographs",
    blurb:
      "One row per photograph — the file it is, what it shows, which check it belongs to, who captioned it and when it was taken. This is the index; Images below is the evidence itself.",
  },
];

/** Above this, say something. A tablet's IndexedDB quota is not a fixed number
 *  — it depends on the device and how much free space it has — so this is a
 *  "look at this" line rather than a limit, chosen to fire long before a real
 *  quota does. */
const WARN_BYTES = 200 * 1024 * 1024;

export default function ExportPanel({ onClose }: { onClose: () => void }) {
  const responses = useResponses();
  const findings = useVisitFindings();
  const hazards = useVisitHazards();
  const adhoc = useAdhoc();
  const verifications = useVerifications();
  const assessedSystems = useSystems();
  const safetyFindings = useSafetyFindings();
  const interviewDays = useInterviewDays();
  const siteDays = useSiteDays();
  const ppeChecks = usePpeChecks();
  const siteAccessLogs = useSiteAccessLogs();
  const toolboxTalks = useToolboxTalks();
  const incidentReports = useIncidentReports();
  const attendanceRegisters = useAttendanceRegisters();
  const evidenceItems = useEvidenceItems();
  const entityCode = useEntityCode();
  /* TWO TABS, NOT ONE LONG SCROLL — Sarel: "the exporting, the sharing...
     all of those pages is very busy." This dialog used to run Images, AI
     merge, the shared-record status, team captures, the import pack AND
     all eighteen workbook sheets down one scrolling column — everything
     the auditor might ever want from "Export", whether or not it was what
     they opened it for. Splitting it in two puts "what do I download" and
     "what moves between devices and people" where each is reachable
     without scrolling past the other — the same split the More menu
     already makes between "Go to" and "Your work, off this device".
     Nothing moved out of this component or lost a control; everything
     below is exactly the row it already was. */
  const [tab, setTab] = useState<"download" | "team">("download");
  /* Same test the masthead's own More button already uses for this dot
     (AppShell.tsx) — locked or errored is something a person has to act
     on; every other state is not news worth a dot on a closed tab. */
  const shared = useShared();
  const sharedNeedsAttention = shared?.state === "locked" || shared?.state === "error";
  const [budget, setBudget] = useState({ count: 0, bytes: 0 });
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void photoBudget().then((b) => live && setBudget(b));
    void isStoragePersisted().then((v) => live && setPersisted(v));
    return () => {
      live = false;
    };
  }, []);
  const uncaptioned = Object.values(responses).reduce(
    (n, r) =>
      n + r.attachments.filter((a) => a.kind === "photo" && !a.caption?.trim()).length,
    0
  );
  const visitId = useVisitId();
  const patch = useStore((s) => s.patch);
  const assistAvailable = useAssistAvailable();
  const [busy, setBusy] = useState<Kind | "images" | "merge" | "all" | null>(null);
  const [mergeProgress, setMergeProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* A partial result is not a failure and must not be dressed as one. The zip
     downloaded; some of it could not be read here. Red would say the export
     did not happen, and the auditor would run it again. */
  const [note, setNote] = useState<string | null>(null);

  /* A photograph is exportable if its BYTES can be reached — on this device,
     or in the record copy. `blobKey` alone is not that test: the key rides in
     the persisted JSON and crosses to every device on the audit, while the
     image itself does not. Filtering on it is how a second auditor's zip came
     out short with nothing saying so. */
  const photos = useMemo(
    () =>
      Object.entries(responses).flatMap(([checkId, r]) =>
        r.attachments
          .filter((a) => a.kind === "photo" && (a.blobKey || a.cloudUrl) && !a.unavailable)
          .map((a) => ({ checkId, a }))
      ),
    [responses]
  );
  const photoCount = photos.length;

  /* The images, zipped, with a manifest. Read straight out of the media store
     rather than from anything the records claim, because a record pointing at a
     blob that is not there is exactly the case worth catching before somebody
     relies on the zip. */
  const downloadImages = async () => {
    setBusy("images");
    setError(null);
    setNote(null);
    try {
      const files: PhotoFile[] = [];
      const rows: string[] = [
        "file,reference,check,caption,caption source,taken,attached,attached by",
      ];
      const q = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const unreachable: string[] = [];
      for (const { checkId, a } of photos) {
        const name = photoFilename(a);
        let blob: Blob;
        try {
          blob = await fullPhotoBlob(a, entityCode, visitId);
        } catch (e) {
          /* NAMED, never skipped. A zip that is quietly short is worse than one
             that is short and says which photographs are missing and why —
             somebody can still go and fetch those from the device that took
             them, but only if they know to. */
          unreachable.push(`${name} — ${e instanceof Error ? e.message : "could not be read"}`);
          continue;
        }
        files.push({ name, bytes: new Uint8Array(await blob.arrayBuffer()) });
        rows.push(
          [
            name,
            a.ref ?? "",
            portalIdFor(entityCode, checkId),
            a.caption?.trim() ?? "",
            a.caption?.trim() ? (a.captionSource === "assistant" ? "Assistant, accepted" : "Auditor") : "NO CAPTION",
            a.takenAt ? new Date(a.takenAt).toISOString() : "",
            new Date(a.createdAt).toISOString(),
            a.createdBy,
          ]
            .map(q)
            .join(",")
        );
      }
      if (!files.length) {
        throw new Error(
          unreachable.length
            ? `None of the ${unreachable.length} photograph${unreachable.length === 1 ? "" : "s"} on this audit could be read here. ${unreachable[0]}`
            : "No stored images to export."
        );
      }
      /* The gaps go INTO the zip, on the manifest, so the file is
         self-describing once it has been emailed on and this screen is gone. */
      const manifest = unreachable.length
        ? [
            ...rows,
            "",
            `"NOT IN THIS ZIP — ${unreachable.length} photograph${unreachable.length === 1 ? "" : "s"} could not be read on the device that exported it"`,
            ...unreachable.map((u) => `"${u.replace(/"/g, '""')}"`),
          ]
        : rows;
      downloadBytes(
        buildPhotoZip(files, manifest.join("\n")),
        exportFilename(entityCode, visitId, "photographs", "zip"),
        "application/zip"
      );
      if (unreachable.length) {
        setNote(
          `${files.length} photograph${files.length === 1 ? "" : "s"} exported. ${unreachable.length} could not be read on this device and ${unreachable.length === 1 ? "is" : "are"} listed at the bottom of the manifest.`
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The images could not be zipped.");
    } finally {
      setBusy(null);
    }
  };

  /* ONE COMBINED COMMENT, DRAFTED FOR EVERY CHECK AT THIS AIRPORT THAT HAS
     SOMETHING TO MERGE. Manual, per entity — nothing here touches a check
     until this button is pressed, same advisory-only rule as every other
     assist task: the model drafts, the field stays a normal editable field
     afterward, nobody has to trust it unread.

     A check with only one source — almost always just the observation, since
     evidenceProves and findings are still rare in practice — needs no model
     call: the merge of one thing with nothing is that one thing, and paying
     for a round trip to say so back would be waste, not care. The model is
     asked for only where there is actually something to reconcile. */
  const runAiMerge = async () => {
    setBusy("merge");
    setError(null);
    setNote(null);
    const targets = checksAt(entityCode)
      .map((check) => {
        const r = responses[check.id];
        if (!r) return null;
        const checkFindings = findings.filter((f) => f.checkId === check.id);
        const sourceCount =
          (r.observation?.trim() ? 1 : 0) +
          (r.evidenceProves?.trim() ? 1 : 0) +
          (checkFindings.length ? 1 : 0);
        return sourceCount > 0 ? { check, r, checkFindings, sourceCount } : null;
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);

    setMergeProgress({ done: 0, total: targets.length });
    let failed = 0;
    let lastError = "";
    for (let i = 0; i < targets.length; i++) {
      const { check, r, checkFindings, sourceCount } = targets[i];
      try {
        const text =
          sourceCount === 1 && r.observation?.trim()
            ? r.observation.trim()
            : await assist("combine", combineContext(check, r, checkFindings));
        patch(check.id, { combinedComment: text, combinedCommentAt: Date.now() });
      } catch (e) {
        failed++;
        lastError = e instanceof Error ? e.message : "The assistant is unavailable.";
      }
      setMergeProgress({ done: i + 1, total: targets.length });
    }
    setBusy(null);
    setMergeProgress(null);
    if (failed) {
      setError(
        `${targets.length - failed} of ${targets.length} combined comments drafted. ${failed} failed — ${lastError}`
      );
    } else {
      setNote(
        `${targets.length} combined comment${targets.length === 1 ? "" : "s"} drafted for ${entityCode}. Review them on each check — this wrote the draft, not a decision.`
      );
    }
  };

  const build = async (kind: Kind, csv: boolean) => {
    setBusy(kind);
    setError(null);
    try {
      /* The Answer Library carries the labels behind the tapped indices, so an
         export without it would say "#3" where ACSA needs a document name. It
         is lazily loaded, so wait for it rather than exporting a worse file. */
      const library = await loadAnswers();
      const x: ExportInput = {
        entity: entityCode,
        visit: visitId,
        checks: checksAt(entityCode),
        responses,
        findings,
        hazards,
        adhoc,
        prior: priorFindingsAt(entityCode),
        verifications,
        systems: assessedSystems,
        safetyFindings,
        interviewDays,
        siteDays,
        ppeChecks,
        siteAccessLogs,
        toolboxTalks,
        incidentReports,
        attendanceRegisters,
        evidenceItems,
        library,
      };
      const one: Record<Exclude<Kind, "full">, () => Sheet> = {
        register: () => registerSheet(x),
        systems: () => systemsSheet(x),
        findings: () => findingsSheet(x),
        hazards: () => hazardsSheet(x),
        closure: () => closureSheet(x),
        evidence: () => evidenceRequestSheet(x),
        isf: () => isfSheet(x),
        interviews: () => interviewsSheet(x),
        attendance: () => attendanceSheet(x),
        attendanceregister: () => attendanceRegisterSheet(x),
        ppe: () => ppeSheet(x),
        siteaccess: () => siteAccessSheet(x),
        toolboxtalk: () => toolboxTalkSheet(x),
        incident: () => incidentSheet(x),
        evidencelog: () => evidenceLogSheet(x),
        summary: () => summarySheet(x),
        photographs: () => photographsSheet(x),
      };

      if (csv) {
        const sheet = kind === "full" ? registerSheet(x) : one[kind]();
        downloadText(toCsv(sheet), exportFilename(entityCode, visitId, kind === "full" ? "register" : kind, "csv"));
      } else if (kind === "full") {
        downloadWorkbook(fullWorkbook(x), exportFilename(entityCode, visitId, "audit"));
      } else {
        downloadWorkbook([aboutSheet(x), one[kind]()], exportFilename(entityCode, visitId, kind));
      }
    } catch (e) {
      /* Say what went wrong. A silent failure on an export looks like a browser
         that swallowed the download, and the auditor waits for a file that is
         never coming. */
      setError(e instanceof Error ? e.message : "The export could not be built.");
    } finally {
      setBusy(null);
    }
  };

  /* EVERY AUDIT THIS DEVICE HOLDS, in one workbook — see lib/exportAll.ts.
     Read from the store at the moment of the press, not from the hooks above,
     which are all scoped to the one audit in view. */
  const downloadAll = async () => {
    setBusy("all");
    setError(null);
    try {
      const library = await loadAnswers();
      const st = useStore.getState();
      const parts = auditParts(
        { byVisit: st.byVisit, findings: st.findings, hazards: st.hazards, evidenceItems: st.evidenceItems },
        library
      );
      const n = parts.length;
      downloadWorkbook(allAuditsWorkbook(parts), `${entityCode}_all-audits_compliance-and-notes_${new Date().toISOString().slice(0, 10)}.xlsx`);
      setNote(`${n} audit${n === 1 ? "" : "s"} exported. Only audits this device holds are included.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The export could not be built.");
    } finally {
      setBusy(null);
    }
  };

  const captured = Object.values(responses).filter((r) => r.captured).length;

  return (
    <div
      className="fixed inset-0 z-[80] flex justify-center overflow-y-auto py-[8vh]"
      style={{ background: "rgba(16,10,32,.5)", backdropFilter: "blur(4px)" }}
      onClick={onClose}
    >
      <div
        className="h-fit w-[min(680px,92vw)] rounded-[16px] border p-[22px]"
        style={{
          background: "var(--panel)",
          borderColor: "var(--line-2)",
          boxShadow: "var(--e3)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-start justify-between gap-3">
          <h3 className="text-[15px] font-bold">Export</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px]"
            style={{ color: "var(--ink-4)" }}
          >
            <IconX width={15} height={15} />
          </button>
        </div>
        <p className="mb-4 text-[12px] leading-[1.55]" style={{ color: "var(--ink-2)" }}>
          {captured} of {checksAt(entityCode).length} check-points captured, {findings.length}{" "}
          {findings.length === 1 ? "finding" : "findings"} raised. Everything is exported as it
          stands — an empty status means not captured, never compliant.
        </p>

        {/* What the evidence is costing the tablet. A device running out of
            storage mid-audit must fail visibly: the browser's own error for a
            full quota is opaque, arrives while somebody is standing on an
            apron, and looks like the app simply refusing to save. */}
        <div
          className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[11px] border px-[10px] py-[8px] text-[11.5px]"
          style={{
            background: budget.bytes > WARN_BYTES ? "var(--warn-bg)" : "var(--sunken)",
            borderColor: budget.bytes > WARN_BYTES ? "var(--warn-line)" : "var(--line-2)",
            color: budget.bytes > WARN_BYTES ? "var(--warn)" : "var(--ink-2)",
          }}
        >
          <span>
            <b>{budget.count}</b> photograph{budget.count === 1 ? "" : "s"} and voice note
            {budget.count === 1 ? "" : "s"} stored on this device, <b>{formatBytes(budget.bytes)}</b>
          </span>
          {uncaptioned > 0 && (
            <span style={{ color: "var(--warn)" }}>
              {uncaptioned} photograph{uncaptioned === 1 ? "" : "s"} with no caption
            </span>
          )}
          {budget.bytes > WARN_BYTES && (
            <span>
              Getting large. Export and reset a finished visit before starting another.
            </span>
          )}
          {/* Whether the browser has agreed not to throw this away. Safari
              clears storage for a site not visited for about a week; Chrome
              evicts under pressure. If the answer is no, say so here rather
              than letting somebody find out after a site visit. */}
          {persisted === false && (
            <span style={{ color: "var(--warn)" }}>
              This browser has not granted persistent storage — it may clear the audit if
              the device runs low or the app goes unopened for a week. Export before you
              leave site.
            </span>
          )}
        </div>

        {/* THE TWO TABS. role="tablist" and the pill shape match the group
            switch CheckDetail.tsx already uses for the same job — one
            pattern for "pick which set of controls I want", not a second
            one invented here. */}
        <div role="tablist" aria-label="Export" className="mb-3.5 flex gap-[5px]">
          {(
            [
              { key: "download", label: "Download" },
              { key: "team", label: "Team & shared" },
            ] as const
          ).map((t) => {
            const on = tab === t.key;
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.key)}
                className="flex items-center gap-[5px] rounded-full border px-[13px] py-[7px] font-display text-[11.5px] font-semibold transition-[var(--t)]"
                style={
                  on
                    ? { background: "var(--acc)", borderColor: "var(--acc)", color: "var(--on-acc)" }
                    : { background: "var(--panel)", borderColor: "var(--line-2)", color: "var(--ink-2)" }
                }
              >
                {t.label}
                {t.key === "team" && sharedNeedsAttention && (
                  <span aria-hidden className="h-[6px] w-[6px] rounded-full" style={{ background: "var(--warn)" }} />
                )}
              </button>
            );
          })}
        </div>

        {tab === "download" && (
          <>
        {/* The images themselves, separately from the workbook. Separate because
          the index is a few kilobytes and the evidence is not: an auditor can
          send the workbook to a discipline lead without a hundred megabytes
          attached, and fetch the images when somebody asks. The filenames match
          the File column of the Photographs sheet exactly. */}
      <div
        className="mb-3.5 flex flex-wrap items-start gap-3 rounded-[11px] border p-3"
        style={{ borderColor: "var(--line)", background: "var(--sunken)" }}
      >
        <div className="min-w-[180px] flex-1">
          <b className="block font-display text-[12.5px] font-semibold">Images</b>
          <span className="mt-[3px] block text-[11.5px] leading-[1.5]" style={{ color: "var(--ink-2)" }}>
            Every photograph as a file, named the way the workbook refers to it
            ({photoCount === 0 ? "none captured yet" : `${photoCount} · ${formatBytes(budget.bytes)}`}),
            with a manifest inside so the zip still reads on its own.
          </span>
        </div>
        <div className="flex shrink-0 gap-[6px]">
          <Btn disabled={busy !== null || photoCount === 0} onClick={downloadImages}>
            <IconDownload width={13} height={13} />
            {busy === "images" ? "Zipping…" : "Download images"}
          </Btn>
        </div>
      </div>

      {/* AI MERGE, entity-wide. Only shown where a model is actually
          configured — assistAvailable mirrors the same probe every other
          assist affordance in the app already gates on, so a deployment
          with no ANTHROPIC_API_KEY sees nothing it cannot use. */}
      {assistAvailable && (
        <div
          className="mb-3.5 flex flex-wrap items-start gap-3 rounded-[11px] border p-3"
          style={{ borderColor: "var(--line)", background: "var(--sunken)" }}
        >
          <div className="min-w-[180px] flex-1">
            <b className="block font-display text-[12.5px] font-semibold">AI merge</b>
            <span className="mt-[3px] block text-[11.5px] leading-[1.5]" style={{ color: "var(--ink-2)" }}>
              Draft one combined comment per check from its observation, what the evidence
              proves and any findings raised — for every check at {entityCode}. A draft, not a
              decision: review it on the check like anything else before it goes anywhere.
            </span>
          </div>
          <div className="flex shrink-0 gap-[6px]">
            <Btn disabled={busy !== null} onClick={runAiMerge}>
              {busy === "merge"
                ? mergeProgress
                  ? `Drafting ${mergeProgress.done}/${mergeProgress.total}…`
                  : "Starting…"
                : "Run AI merge"}
            </Btn>
          </div>
        </div>
      )}
          </>
        )}

        {tab === "team" && (
          <>
      <SharedPanel />

      <TeamMerge />

      <ImportPackPanel />
          </>
        )}

      {error && (
          <div
            className="mb-3 rounded-[11px] border px-3.5 py-2.5 text-[12px]"
            style={{ borderColor: "var(--bad)", background: "var(--bad-bg)", color: "var(--bad)" }}
          >
            {error}
          </div>
        )}

        {note && (
          <div
            className="mb-3 rounded-[11px] border px-3.5 py-2.5 text-[12px]"
            style={{ borderColor: "var(--warn-line)", background: "var(--warn-bg)", color: "var(--warn)" }}
          >
            {note}
          </div>
        )}

        {tab === "download" && (
          <>
        <div
          className="mb-[7px] flex flex-wrap items-start gap-3 rounded-[11px] border p-3"
          style={{ borderColor: "var(--acc)", background: "var(--sunken)" }}
        >
          <div className="min-w-[180px] flex-1">
            <b className="block font-display text-[12.5px] font-semibold">All audits — compliance &amp; notes</b>
            <span className="mt-[3px] block text-[11.5px] leading-[1.5]" style={{ color: "var(--ink-2)" }}>
              One workbook for every audit on this device. Start at <i>Compliance &amp; notes</i>: every
              verdict (desk, field, evidence, site inspection, combined) and every note beside it, one
              row per check-point per audit. <i>Compliant notes</i> holds the notes written on checks that
              are fine. A blank verdict means not captured, never compliant.
            </span>
          </div>
          <div className="flex shrink-0 gap-[6px]">
            <Btn disabled={busy !== null} onClick={downloadAll}>
              <IconDownload width={13} height={13} />
              {busy === "all" ? "Building…" : "Excel"}
            </Btn>
          </div>
        </div>
        <div className="flex flex-col gap-[7px]">
          {OPTIONS.map((o) => (
            <div
              key={o.kind}
              className="flex flex-wrap items-start gap-3 rounded-[11px] border p-3"
              style={{ borderColor: "var(--line)", background: "var(--sunken)" }}
            >
              <div className="min-w-[180px] flex-1">
                <b className="block font-display text-[12.5px] font-semibold">{o.title}</b>
                <span
                  className="mt-[3px] block text-[11.5px] leading-[1.5]"
                  style={{ color: "var(--ink-2)" }}
                >
                  {o.blurb}
                </span>
              </div>
              <div className="flex shrink-0 gap-[6px]">
                <Btn disabled={busy !== null} onClick={() => build(o.kind, false)}>
                  <IconDownload width={13} height={13} />
                  {busy === o.kind ? "Building…" : "Excel"}
                </Btn>
                <Btn variant="ghost" disabled={busy !== null} onClick={() => build(o.kind, true)}>
                  CSV
                </Btn>
              </div>
            </div>
          ))}
        </div>

        <p className="mt-4 text-[11px] leading-[1.55]" style={{ color: "var(--ink-3)" }}>
          Word report templates come next — see the design document, phase 4. Photographs and
          voice notes are counted in the register but stay on the device; the evidence pack that
          carries them out is part of that same phase.
        </p>
          </>
        )}
      </div>
    </div>
  );
}
