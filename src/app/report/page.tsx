"use client";

/** THE PRINTABLE ROOT-CAUSE REPORT — a standalone route, deliberately OUTSIDE
 *  the `(app)` route group so it does NOT get AppShell's nav bars. A report
 *  meant to be printed or saved as a PDF should look like a report on screen
 *  too, not like the app with a table in it, and nothing here needs the
 *  nav's search, role switcher or sync status.
 *
 *  Reads only `?discipline=` from the URL — everything else (entity, visit,
 *  the findings themselves, the auditor's name) comes off the SAME persisted
 *  store a new tab opened from the Review page already shares, via
 *  IndexedDB. No entity/visit param to keep in sync, no risk of it reading a
 *  stale query string: see ReviewRiskReport.tsx for the report itself. */

import { FOOTER_BUILD, reportRunningHead, revisionFor, revisionText } from "@/lib/reportIdentity";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAdhoc, useVerifications, useEntityCode, useEvidenceItems, useResponses, useStore, useCompliantFindings, useVisitFindings, useVisits } from "@/lib/store";
import { withLinkedPhotos } from "@/lib/walkPhotos";
import { useOutstanding } from "@/lib/carryforward";
import ReviewRiskReport, { ALL_DISCIPLINES_LABEL, type PreviousFindingRow } from "@/components/ReviewRiskReport";
import { downloadReportPdf } from "@/lib/reportPdf";
import { localDate } from "@/lib/attendance";
import { findingRef } from "@/lib/refNumbers";
import { controlledFilename, readiness, canExport, classCounts, isDocumentConflict, pendingBreakdown, issueRevision, approverIsIndependent, type IssuedRevision, type ReportStatus } from "@/lib/reportModel";
import Link from "next/link";
import { entity as entityOf } from "@/lib/programme";
import { useRefNumbers } from "@/lib/useRefNumbers";

function ReportInner() {
  const searchParams = useSearchParams();
  const raw = searchParams.get("discipline") ?? "";
  /* `all` = the airport-wide report: every discipline at this airport. */
  const wholeAirport = raw.toLowerCase() === "all";
  const discipline = wholeAirport ? ALL_DISCIPLINES_LABEL : raw;
  const [busy, setBusy] = useState(false);
  const [annexure, setAnnexure] = useState(true);
  /* The full version: the same report with every compliant note added. */
  const [withCompliant, setWithCompliant] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  /* Same hydration gate AppShell gives every other screen — see that
     component's own note on the hydration race. This page has no shell to
     borrow it from. */
  const hydrated = useStore((s) => s.hydrated);
  /* This page has no shell, so it hands out report refs itself. */
  useRefNumbers();
  const everyFinding = useStore((s) => s.findings);
  const entityCode = useEntityCode();
  const visitId = useStore((s) => s.visit);
  const auditor = useStore((s) => s.auditor);
  const ownFindings = useVisitFindings();
  const responses = useResponses();
  const adhocItems = useAdhoc();
  /* A finding's walk-item and check photographs belong in the report (3 Dec 2026). */
  const findings = useMemo(() => withLinkedPhotos(ownFindings, adhocItems, responses, visitId), [ownFindings, adhocItems, responses, visitId]);
  const compliantRaw = useCompliantFindings();
  const compliantAll = useMemo(() => withLinkedPhotos(compliantRaw, adhocItems, responses, visitId), [compliantRaw, adhocItems, responses, visitId]);
  const evidenceItems = useEvidenceItems();
  const visits = useVisits(entityCode);
  const visitLabel = visits.find((v) => v.id === visitId)?.label ?? visitId;

  const scoped = useMemo(
    () => (wholeAirport ? findings : findings.filter((f) => f.discipline === discipline)),
    [findings, discipline, wholeAirport]
  );

  const compliantScoped = useMemo(
    () => (wholeAirport ? compliantAll : compliantAll.filter((f) => f.discipline === discipline)),
    [compliantAll, discipline, wholeAirport]
  );

  const outstanding = useOutstanding();
  const verifications = useVerifications();
  const previous = useMemo<PreviousFindingRow[]>(
    () =>
      outstanding
        .filter((o) => wholeAirport || o.discipline === discipline)
        .map((o) => {
          const v = verifications[o.key];
          const notes = [
            ...(v?.progress ?? []).map((n) => n.note),
            v?.action ? `Action: ${v.action}` : "",
            v?.evidence ? `Evidence: ${v.evidence}` : "",
          ].filter((t) => t && t.trim());
          return {
            key: o.key,
            ref: o.source === "carried" ? findingRef(everyFinding.find((x) => x.id === o.key) ?? { entity: "", discipline: "", findingType: undefined, refNo: undefined }) : o.key,
            discipline: o.discipline,
            system: o.system,
            raisedAt: o.originLabel,
            finding: o.finding,
            rating: o.rating,
            status: v?.outcome ?? "Not yet verified",
            comments: notes,
          };
        }),
    [outstanding, verifications, discipline, wholeAirport, everyFinding]
  );

  const [showPrep, setShowPrep] = useState(false);
  /* Document control: revisions issued for this airport and discipline, and who
     approved. Kept on this device (no shared store exists yet), so it is shown
     as such in the panel. */
  const ctlKey = `squawk.doccontrol.${entityCode}.${discipline}`;
  const [register, setRegister] = useState<IssuedRevision[]>([]);
  const [mode, setMode] = useState<ReportStatus>("Interim");
  const [approver, setApprover] = useState("");
  const [ack, setAck] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(ctlKey);
      if (raw) { const j = JSON.parse(raw); setRegister(Array.isArray(j.register) ? j.register : []); setApprover(typeof j.approver === "string" ? j.approver : ""); }
    } catch { /* storage unavailable: start empty */ }
  }, [ctlKey]);
  const saveCtl = (r: IssuedRevision[], a: string) => { try { localStorage.setItem(ctlKey, JSON.stringify({ register: r, approver: a })); } catch { /* ignore */ } };
  const latest = register.reduce<IssuedRevision | null>((m, r) => (!m || r.revision > m.revision ? r : m), null);
  const issueDay = localDate(Date.now());
  const approved = approverIsIndependent(approver, auditor);
  const issuesFor = useMemo(
    () => readiness({ airportName: entityOf(entityCode)?.name ?? null, disciplineName: discipline || null, auditPeriod: visitLabel || null, issueDate: issueDay, preparedBy: auditor || null, findings: scoped.filter((f) => !f.internalOnly), lowPhotoCount: 0, previousNotVerified: previous.filter((p) => p.status === "Not yet verified").length }, mode),
    [entityCode, discipline, visitLabel, auditor, scoped, previous, mode, issueDay]
  );
  const gate = canExport(issuesFor, mode, { approved, warningsAcknowledged: ack });
  const snapshot = useMemo(
    () => JSON.stringify([
      ...scoped.filter((f) => !f.internalOnly).map((f) => [f.id, f.title, f.description, f.findingType, f.severity, f.likelihood, f.timeline, f.actionPlan]),
      ...compliantScoped.map((f) => ["compliant", f.id, f.title, f.description]),
    ]),
    [scoped, withCompliant, compliantScoped]
  );
  const airportShort = entityOf(entityCode).name.replace(/ International Airport$| Airport$/i, "");

  if (!hydrated) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center">
        <p className="text-[12px]" style={{ color: "#5B5570" }}>Loading your audit…</p>
      </div>
    );
  }

  if (!discipline) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center p-8 text-center">
        <p className="text-[13px]" style={{ color: "#5B5570" }}>
          No discipline given — open this report from the &ldquo;Generate report&rdquo; button on the Review
          page&rsquo;s Risk &amp; root cause tab, with a discipline picked in its filters.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Screen-only toolbar — hidden in print via .rr-report-toolbar's own
          @media print rule in ReviewRiskReport.tsx, so it never shows up on
          the PDF itself. */}
      <div
        className="rr-report-toolbar sticky top-0 z-10 flex items-center justify-between border-b px-5 py-3"
        style={{ background: "#FFFFFF", borderColor: "#DEDAEA" }}
      >
        <span className="text-[12px]" style={{ color: "#5B5570" }}>
          Report preview &mdash; {discipline}
        </span>
        <div className="flex items-center gap-3">
          {err && (
            <span className="text-[11px]" style={{ color: "#B3261E" }}>
              {err}
            </span>
          )}
          <label className="flex items-center gap-2 text-[12px]" style={{ color: "#2D1956" }}>
            <input type="checkbox" checked={annexure} onChange={(e) => setAnnexure(e.target.checked)} />
            Include Photographic evidence section
          </label>
          <label className="flex items-center gap-2 text-[12px]" style={{ color: "#2D1956" }}>
            <input type="checkbox" checked={withCompliant} onChange={(e) => setWithCompliant(e.target.checked)} data-testid="include-compliant" />
            Full version: include compliant notes ({compliantScoped.length})
          </label>
          <button
            type="button"
            onClick={() => setShowPrep((v) => !v)}
            data-testid="prepare-report"
            className="rounded-[8px] border px-3 py-2 text-[12px] font-semibold"
            style={{ borderColor: "#DEDAEA", color: "#2D1956", background: "#FFFFFF" }}
          >
            Prepare report ({issuesFor.filter((x) => x.level === "blocker").length} blocking, {issuesFor.filter((x) => x.level === "warning").length} to review)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-[8px] border px-3 py-2 text-[12px] font-semibold"
            style={{ borderColor: "#DEDAEA", color: "#2D1956", background: "#FFFFFF" }}
          >
            Print
          </button>
          <button
            type="button"
            disabled={busy || !gate.ok}
            title={gate.ok ? undefined : gate.reason}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const root = document.querySelector<HTMLElement>(".rr-report-page");
                if (!root) throw new Error("Report not on screen yet");
                const res = issueRevision(register, { status: mode, issueDate: issueDay, snapshot, airportShort, discipline, withCompliant });
                setRegister(res.register);
                saveCtl(res.register, approver);
                await downloadReportPdf(
                  root,
                  res.issued.filename,
                  { header: reportRunningHead({ airportName: entityOf(entityCode).name, discipline, revision: revisionText(res.issued.revision) }), footerSuffix: FOOTER_BUILD }
                );
              } catch (e) {
                setErr(`Could not create the PDF (${e instanceof Error ? e.message : "unknown error"}). Use Print and choose Save as PDF.`);
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-[8px] px-4 py-2 text-[12px] font-semibold disabled:opacity-60"
            style={{ background: "#2D1956", color: "#FFFFFF" }}
          >
            {busy ? "Preparing PDF…" : "Download PDF"}
          </button>
        </div>
      </div>
      {showPrep && (
        <div className="rr-report-toolbar border-b px-5 py-3" style={{ background: "#FBFAFD", borderColor: "#DEDAEA" }} data-testid="prepare-panel">
          <div className="mb-2 text-[12px] font-semibold" style={{ color: "#2D1956" }}>
            Prepare report &mdash; document control (kept on this device)
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-3 text-[12px]" data-testid="doc-control">
            <label>Status{" "}
              <select value={mode} onChange={(e) => setMode(e.target.value as ReportStatus)} data-testid="doc-status" className="rounded border px-1 py-0.5">
                <option value="Interim">For review</option>
                <option>Final</option>
              </select>
            </label>
            <span>Prepared by: <strong>{auditor || "not recorded"}</strong></span>
            <span>Issue date: <strong>{issueDay}</strong></span>
            <span>Latest issued: <strong data-testid="doc-latest">{latest ? `R${String(latest.revision).padStart(2, "0")} (${latest.status}, ${latest.issueDate})` : "none yet"}</strong></span>
            {mode === "Final" && (
              <>
                <label>Approved by{" "}
                  <input value={approver} onChange={(e) => { setApprover(e.target.value); saveCtl(register, e.target.value); }} data-testid="doc-approver" placeholder="name of an independent reviewer" className="rounded border px-1 py-0.5" />
                </label>
                {!approved && <span style={{ color: "#B3261E" }}>A Final issue needs an approver other than the preparer.</span>}
                <label><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I accept the open limitations below</label>
              </>
            )}
            {!gate.ok && <span style={{ color: "#B3261E" }} data-testid="doc-gate">{gate.reason}</span>}
          </div>
          {issuesFor.length === 0 ? (
            <div className="text-[12px]" style={{ color: "#1B7F4B" }}>Nothing outstanding.</div>
          ) : (
            <ul className="space-y-1 text-[12px]">
              {issuesFor.map((x, i) => {
                const f = x.findingId ? scoped.find((y) => y.id === x.findingId) : undefined;
                return (
                  <li key={i} style={{ color: x.level === "blocker" ? "#B3261E" : "#8A5A00" }}>
                    <strong>{x.level === "blocker" ? "Blocking" : "To review"}:</strong> {x.message}{" "}
                    {f && <span>({findingRef(f)}) </span>}
                    <Link href={f ? "/review" : "/setup"} className="underline">Open</Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 text-[11px]" style={{ color: "#5B5570" }}>
            {(() => { const vis = scoped.filter((f) => !f.internalOnly); const c = classCounts(vis); const p = pendingBreakdown(vis); const dc = vis.filter(isDocumentConflict).length; return `${c.nonCompliance} confirmed non-compliance(s), ${c.observation} observation(s) (${dc} document conflict(s)), ${c.pending} awaiting verification (${p.evidenceRequests} evidence request(s), ${p.verificationRows} to verify on site).`; })()}
          </div>
        </div>
      )}
      <ReviewRiskReport
        findings={scoped}
        discipline={discipline}
        entityCode={entityCode}
        responses={responses}
        evidenceItems={evidenceItems}
        visitLabel={visitLabel}
        auditor={auditor}
        previous={previous}
        photoAnnexure={annexure}
        compliantFindings={withCompliant ? compliantScoped : undefined}
        compliantCounted={compliantScoped}
        approval={mode === "Final" && approved ? { approvedBy: approver.trim(), approvedAt: issueDay } : null}
        revisionLabel={revisionText(revisionFor(register, mode, snapshot))}
      />
    </>
  );
}

export default function ReportPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-[13px]">Loading…</div>}>
      <ReportInner />
    </Suspense>
  );
}
