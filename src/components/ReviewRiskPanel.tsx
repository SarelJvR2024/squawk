"use client";

/** THE RIGHT-HAND PANEL for the Review risk-fields addendum's table — §3.
 *  One finding (an observation or non-compliance) at a time: Type, the
 *  hierarchy it's linked to (and able to reassign it), a Timeline
 *  selector, its own notes/photos/recordings, the linked audit check's
 *  compliance (read-only), Impact areas, Root cause categories + notes +
 *  Confirmed toggle.
 *
 *  16 Nov 2026 — SEVERITY, LIKELIHOOD AND THE MINI MATRIX ARE GONE FROM THIS
 *  PANEL. Sarel: "we're not going to do severity and likelihood ratings on
 *  a finding level, for now... only on an asset system level." This panel
 *  used to reuse RatingPicker (the asset-system screen's own segmented-
 *  button control) plus a small read-only mini-matrix visualising the
 *  chosen cell; both are removed, along with the "Not rated — pick severity
 *  and likelihood above" result line. `priorityFor` (src/lib/reviewRisk.ts)
 *  is untouched — it is still how the asset-system level derives its band —
 *  this panel simply no longer calls it. See FindingDetail.tsx and
 *  findings/page.tsx for the same removal on the other two screens that
 *  used to let an auditor rate a Finding directly.
 *
 *  Every number and word still on this panel comes from src/lib/risk.ts and
 *  src/lib/reviewRisk.ts — nothing here restates a band label, for the same
 *  reason risk.ts's own header explains at length. */

import { useMemo, useState } from "react";
import { PriorityBadge, RiskSelect } from "@/components/TriageCells";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import { priorityFor } from "@/lib/reviewRisk";
import { useRouter } from "next/navigation";
import {
  FINDING_TYPE_LABEL,
  IMPACT_AREAS,
  ROOT_CAUSES,
  TIMELINES,
  findingTypeFor,
  toggleMulti,
} from "@/lib/reviewRisk";
import { evidenceAxisFor, reviewCombinedCompliance } from "@/lib/review";
import { assist, useAssistAvailable } from "@/lib/assist";
import { buildTriageContext, parseTriage, wordingPatch } from "@/lib/triageSuggest";
import { TRACKING_LABEL, trackingStage } from "@/lib/evidence";
import { entity as entityOf } from "@/lib/programme";
import { checksAt, checksOf, disciplinesAt, systemsOf } from "@/lib/register";
import { ALL_PROCEDURES, docRefLabel, procedureMatches } from "@/lib/library";
import { useStore, useEvidenceItems, useFieldSaveStatus, useResponses, useVisitId, useAdhoc } from "@/lib/store";
import { withLinkedPhotos } from "@/lib/walkPhotos";
import { AttachmentStrip, PhotoButton } from "@/components/Capture";
import { Chip, Pill, SaveStatusPill } from "@/components/ui/primitives";
import type { Compliance, Finding } from "@/lib/types";

/** Read-only — same tone convention as ReviewDetail.tsx's own StatusCell,
 *  recomputed here rather than imported since that component is local
 *  (not exported) and this is a presentation detail, not shared logic
 *  worth a new export. */
const COMPLIANCE_TONE: Record<Compliance, "good" | "bad" | "warn" | "neutral" | "accent"> = {
  C: "good",
  NC: "bad",
  NV: "warn",
  OBS: "accent",
  "N/A": "neutral",
};
const COMPLIANCE_LABEL: Record<Compliance, string> = {
  C: "Compliant",
  NC: "Non-compliant",
  NV: "Needs evidence",
  OBS: "Observation",
  "N/A": "Not applicable",
};

export type RiskPatch = Pick<
  Finding,
  | "impactAreas"
  | "rootCauseCategories"
  | "rootCauseNote"
  | "rootCauseConfirmed"
  | "findingType"
  /* The drawer had no way to set Timeline at all — only the table's own
     inline <select> did. Sarel's redesign spec: "Full Risk Matrix &
     Timeline selectors" in the drawer. */
  | "timeline"
  /* Severity / Likelihood live ONLY here now (the table no longer carries them). */
  | "severity"
  | "likelihood"
  /* PRIORITY 4 (review redesign) — Discipline/Asset system/Audit check,
     added so the hierarchy editor below can patch through the SAME
     onChange every other field here already uses, rather than a second
     callback prop just for these three. */
  | "discipline"
  | "system"
  | "checkId"
  /* PRIORITY 7 (review redesign) — description becomes editable here so
     the "Suggest wording" AI action below has an ordinary field to
     improve, not a read-only paragraph with nowhere for an accepted
     suggestion (or a human tweak) to land. */
  | "description"
  /* The airport's own action & improvement plan — see this field's own
     doc comment in types.ts and the textarea below. */
  | "actionPlan"
  /* CRITICAL/SAFETY — build prompt 8 (Issues screen, 22 Nov 2026): set here,
     alongside Type, during classification — see their own doc comments on
     Finding (types.ts) for what each means and how Safety differs from an
     Immediate Safety Finding. */
  | "critical"
  | "safetyTag"
  /* CITE A PROCEDURE — build prompt 9 (Library). See Finding.citedDocs'
     own doc comment in types.ts. */
  | "citedDocs"
  /* HEADLINE, EDITABLE HERE TOO — Sarel, after correcting a finding's
     notes: "it now left the old note and the new note, it should only
     have my corrected note, not the original voice transcription." The
     table's Finding cell shows `title` (bold) and `description` (muted)
     as two DIFFERENT things on purpose — a short headline plus genuine
     extra detail — but a finding raised from a walk capture or an import
     (importPack.ts's own `title: f.row.title`) can get the raw, unedited
     transcript AS its title, with no human headline ever written. Until
     now this drawer had no way to touch that text at all — only
     `description` was editable — so a correction typed into Notes just
     sat next to the uncorrected title forever instead of replacing it.
     This field is that missing control. */
  | "title"
>;

export default function ReviewRiskPanel({
  finding: findingProp,
  entityCode,
  onChange: onChangeProp,
  onClose,
  onOpenCheck,
  onDelete,
}: {
  finding: Finding;
  /** For the hierarchy editor's own discipline/system/check option lists —
   *  same entity-scoped register reads ReviewRiskTable's filters already
   *  use, never a second copy of the register. */
  entityCode: string;
  /** The caller owns the write (ReviewPage calls updateFinding), same
   *  division of labour as RecordActions' own onChange. */
  onChange: (patch: Partial<RiskPatch>) => void;
  /** PRIORITY 1 — the panel now only renders when a row is selected (see
   *  /review's own page), so it needs a way back to "nothing selected,
   *  full-width table" rather than staying pinned to the last row forever. */
  onClose: () => void;
  /** PRIORITY 4 — "From linked audit check" (below) hands off to that
   *  check's own full record, rather than duplicating its own editing UI
   *  here.
   *
   *  REWIRED, build prompt 8 (22 Nov 2026, the Issues screen) — review/
   *  page.tsx's own "By check" tab/ReviewDetail (the previous destination
   *  this handed off to) is retired: folded into the Checks screen itself
   *  ("everything for one check is captured on that screen, nothing
   *  duplicated elsewhere" — build prompt 3), not into Issues, which is
   *  finding-centric. issues/page.tsx's own onOpenCheck now navigates
   *  there directly (`router.push(/capture?check=${checkId})`) instead of
   *  switching a tab/tree's own discipline+active-check state, which no
   *  longer exists to switch. */
  onOpenCheck: (checkId: string) => void;
  /** Sarel: "add an option to delete a finding from the root cause tab."
   *  Wired to the store's own `removeFinding` — present since the Import
   *  pack's undo needed it, but with no button anywhere before this one
   *  (see removeFinding's own doc comment in store.ts). The caller owns
   *  the actual removal and closing the panel afterward, same division
   *  of labour as onChange/onClose. */
  onDelete: () => void;
}) {
  const responses = useResponses();
  /* The photographs a finding points at (its walk item, its check) show in the
     drawer too, not only its own — display only, nothing written back. */
  const adhocItems = useAdhoc();
  const visitForPhotos = useVisitId();
  const finding = useMemo(
    () => withLinkedPhotos([findingProp], adhocItems, responses, visitForPhotos)[0],
    [findingProp, adhocItems, responses, visitForPhotos]
  );
  const router = useRouter();
  const type = findingTypeFor(finding);
  /* Arms on the first click, fires on the second — a finding can carry a
     root cause, an action plan, photos and voice notes, so one stray tap
     must not lose all of it. Resets if the panel switches to a different
     finding (the `key={finding.id}` the caller already mounts this under
     remounts the component on every selection change, so this needs no
     extra reset of its own). */
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  /* CITE A PROCEDURE (build prompt 9) — the picker is closed by default;
     opened on demand so a finding that already has what it needs doesn't
     carry an idle search box. Resets per finding, same `key={finding.id}`
     remount reasoning as `dirty` above. */
  const [procPickerOpen, setProcPickerOpen] = useState(false);
  const [procQuery, setProcQuery] = useState("");

  /* PRIORITY 2 (review redesign) — "show saving, saved and failed states;
     never silently lose an edit." `dirty` is a plain boolean, not a fresh
     Date.now() read here — calling Date.now() inside a component is an
     impure-during-render risk the React Compiler's own lint rule refuses
     (`react-hooks/purity`), so the timestamp useFieldSaveStatus compares
     against is `finding.updatedAt`, already stamped by updateFinding
     itself (store.ts, same set() call as lastSavedAt) the moment this
     edit actually lands — not a second, independently-read clock that
     could disagree with it. Reset to false on every finding change (the
     `key={finding.id}` the caller already passes remounts this component
     per finding, so this is really "edited since THIS finding opened,"
     not carried stale from the last one). */
  const [dirty, setDirty] = useState(false);
  function onChange(patch: Partial<RiskPatch>) {
    setDirty(true);
    onChangeProp(patch);
  }
  const saveStatus = useFieldSaveStatus(dirty ? (finding.updatedAt ?? null) : null);

  /* PRIORITY 4 (review redesign) — "allow editing of Discipline, Asset
     system and Audit check. Prevent incompatible hierarchy links."
     Discipline is required (the type itself never allows it empty); Asset
     system and Audit check are both optional ("General"), stored as ""
     and null respectively — same convention ReviewRiskTable's own display
     already reads (f.system ? f.system : "General"), never a sentinel
     string like "General" written into the record itself.

     Changing discipline can orphan the system/check the auditor had
     picked (a system/check that belongs to the OLD discipline, not the
     new one) — cleared here rather than left pointing at a hierarchy
     level that no longer lines up, which is what "prevent incompatible
     links" means for an edit rather than a filter. Changing system alone
     can equally orphan just the check. There is nothing to extract from
     ReviewRiskTable's own discipline→system FILTER logic (a different
     problem: narrowing options, not clearing a stored value) — this is
     self-contained, entity-scoped register reads, same functions. */
  const disciplineOptions = disciplinesAt(entityCode);
  const systemOptions = systemsOf(entityCode, finding.discipline);
  const checkOptions = checksOf(entityCode, finding.discipline, finding.system || undefined);

  function onDisciplineChange(nextDiscipline: string) {
    const validSystems = systemsOf(entityCode, nextDiscipline);
    const nextSystem = finding.system && validSystems.includes(finding.system) ? finding.system : "";
    const validCheckIds = new Set(
      checksOf(entityCode, nextDiscipline, nextSystem || undefined).map((c) => c.id)
    );
    const nextCheckId = finding.checkId && validCheckIds.has(finding.checkId) ? finding.checkId : null;
    onChange({ discipline: nextDiscipline, system: nextSystem, checkId: nextCheckId });
  }

  function onSystemChange(nextSystem: string) {
    const validCheckIds = new Set(
      checksOf(entityCode, finding.discipline, nextSystem || undefined).map((c) => c.id)
    );
    const nextCheckId = finding.checkId && validCheckIds.has(finding.checkId) ? finding.checkId : null;
    onChange({ system: nextSystem, checkId: nextCheckId });
  }

  /* PRIORITY 4 — "Show all relevant... compliance assessments, clearly
     identifying their source." For a finding with no checkId there is no
     check-level compliance to show at all — the summary below is omitted
     entirely, not rendered empty. For one that has it, this reads the
     EXACT same three axes and the exact same derivation ReviewDetail.tsx's
     own sticky compliance strip uses (reviewCombinedCompliance/
     evidenceAxisFor, src/lib/review.ts) — never re-derived, and never
     editable here: editing happens on the real "By check" tab, which
     "Open" below hands off to. */
  const evidenceItems = useEvidenceItems();
  const addFindingAttachment = useStore((s) => s.addFindingAttachment);
  const removeFindingAttachment = useStore((s) => s.removeFindingAttachment);
  const updateFindingAttachment = useStore((s) => s.updateFindingAttachment);
  const auditor = useStore((s) => s.auditor);
  const visitId = useVisitId();
  const linkedCheck = useMemo(
    () => (finding.checkId ? checksAt(entityCode).find((c) => c.id === finding.checkId) : undefined),
    [entityCode, finding.checkId]
  );
  /* CODE REVIEW ON BUILD PROMPT 8's OWN BRANCH — `responses` (useResponses)
     is always THIS VISIT's own data; it was safe to read unconditionally
     here because every caller before this prompt only ever passed a
     current-visit finding (review/page.tsx's own `useVisitFindings()`).
     The Issues screen's "All"/"Critical"/"Safety"/"Closed" filters are the
     first callers to pass an ENTITY-WIDE finding (useEntityFindings(),
     possibly raised visits ago) into this same panel — without this guard,
     an old finding would show THIS VISIT's unrelated answer for its linked
     check as if it were that finding's own context, which can read as
     "already fixed" or "still wrong" for a reason that has nothing to do
     with the finding on screen. Gated on originVisit rather than dropped
     for every finding with a checkId, so the common case (a finding raised
     this visit, viewed under any filter) keeps its live context exactly as
     before. */
  const linkedResponse =
    finding.checkId && finding.originVisit === visitId ? responses[finding.checkId] : undefined;
  /* The compliance editor works for EVERY audit-check row of this visit, also
     one nobody has answered yet (a "Pull in notes" row has no response record
     until the first tap), so it reads the response or an empty one. */
  const getResponse = useStore((s) => s.response);
  const editResponse =
    finding.checkId && finding.originVisit === visitId ? (responses[finding.checkId] ?? getResponse(finding.checkId)) : undefined;
  const linkedEvidenceAxis = useMemo(() => {
    if (!editResponse || !finding.checkId) return null;
    const forThisCheck = evidenceItems.filter((e) => e.checkIds.includes(finding.checkId!));
    return evidenceAxisFor(editResponse.evidenceVerdict, forThisCheck);
  }, [editResponse, evidenceItems, finding.checkId]);
  /* ONE INSPECTION RATING. The walkabout (fieldCompliance) and the reviewer's
     site inspection (siteInspection) are the same judgement recorded on two
     screens, so the panel shows one row (Sarel, 7 Dec 2026: "they both refer
     to the same compliance rating"). The reviewer's value wins when both are
     set; editing writes both so the two screens never disagree. */
  const linkedInspection = editResponse ? (editResponse.siteInspection ?? editResponse.fieldCompliance ?? null) : null;
  const linkedCombined = editResponse
    ? overallCompliance(editResponse.compliance, linkedInspection, linkedEvidenceAxis, null)
    : null;
  /* OVERRIDE THE COMPLIANCE HERE (Sarel, 7 Dec 2026: "i need to be able to
     override the compliance in the triage page ... show the compliances for
     audit check, inspections and evidence and allow the user to edit it so
     that the overall compliance can update"). Each axis is written to the
     linked audit check's own response (the same fields the Checks, Inspection
     and Review screens write), and the finding's type then follows the new
     overall: Non-compliant -> Non-compliance, Not verified -> Requires
     evidence, Compliant / N/A -> Compliant. An Observation is the auditor's
     own judgement and is left as it is. */
  const setCheckCompliance = useStore((s) => s.setCompliance);
  const setCheckField = useStore((s) => s.setFieldCompliance);
  const patchResponse = useStore((s) => s.patch);
  function editAxis(axis: ComplianceAxis, v: Compliance | null) {
    if (!finding.checkId || !editResponse) return;
    if (axis === "compliance") setCheckCompliance(finding.checkId, v);
    else if (axis === "inspection") {
      setCheckField(finding.checkId, v);
      patchResponse(finding.checkId, { siteInspection: v });
    } else patchResponse(finding.checkId, { evidenceVerdict: v });
    const next = {
      compliance: axis === "compliance" ? v : editResponse.compliance,
      inspection: axis === "inspection" ? v : linkedInspection,
      evidence: axis === "evidence" ? v : editResponse.evidenceVerdict,
    };
    const forCheck = evidenceItems.filter((e) => e.checkIds.includes(finding.checkId!));
    const overall = overallCompliance(next.compliance, next.inspection, evidenceAxisFor(next.evidence, forCheck), null);
    const type = typeForOverall(overall, finding.findingType);
    if (type && type !== finding.findingType) onChange({ findingType: type });
  }

  /* PRIORITY 7 (review redesign) — "Suggest wording" beside the
     description. Reuses the existing "polish" task/polishContext
     (src/lib/assistPrompts.ts, src/lib/assist.ts) rather than a new
     prompt — polishContext's own doc comment names "a finding's title"
     as exactly the `about` argument this call supplies, and "polish" was
     already written, reviewed and shares SYSTEM's house rules (never
     invent a fact; the auditor decides); it had simply never been called
     from anywhere before this. EPHEMERAL, ON PURPOSE, same convention as
     EvidenceReviewPanel's own suggestion state: nothing is written until
     Accept, and Reject clears this local state rather than persisting a
     rejected draft anywhere — see this file's own onChange wrapper for
     why `key={finding.id}` is what resets it between findings, not an
     effect here.

     16 Nov 2026 — WIDENED CONTEXT. Sarel: "have a look at the discipline,
     asset system, and the audit check that is linked to the finding... to
     reword and describe the audit finding in that context... make sure
     all facts are double checked for the correct airport." polishContext
     now also takes the linked check's own requirement text (so the
     rewrite speaks to what ACSA actually asked for, not a generic
     tidy-up) and the entity's full airport name (feeds SYSTEM's new
     house rule 8 — never name or cite a different airport). Both come
     from state this panel already computes: `linkedCheck` above, and
     `entityCode` the caller already passes in.

     16 Nov 2026 — root-cause-screen redesign spec asked for three
     separate AI tools: "Grammar check, Technical phrasing, and ACSA
     guidance alignment (all outputs presented as Accept/Reject
     proposals)." Deliberately NOT built as three buttons calling the
     model three times over the same text: the "polish" task above
     already does all three in one pass (its own instruction: fix
     grammar and sentence structure; write in terms that answer the
     linked check's requirement, never claiming it was or wasn't met;
     never invent a fact). Three separate calls on the same note would
     risk three subtly different rewrites with no way to tell an auditor
     which is "the" proposal — one unified pass is the same safety
     property PRIORITY 7 already asked for, just not fragmented. The
     button's own `title` below spells out all three, since the UI
     previously gave no sign it covered more than wording. */
  const aiOn = useAssistAvailable();
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [editingSuggestion, setEditingSuggestion] = useState(false);
  const [suggestionEditText, setSuggestionEditText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  /* REVERT, AFTER ACCEPTING — Sarel: "find some user-friendly way that we
     can... revert back to the old notes." Accept used to simply overwrite
     `description` with no way back; this remembers what it overwrote (one
     level, the same "last edit" depth every other undo in this app keeps)
     so a second tap can put it back. Cleared whenever a FRESH suggestion
     is generated or the finding changes (key={finding.id} on the caller
     unmounts this anyway), so "revert" never reaches back past the
     suggestion that is actually on screen. */
  const [preAcceptDescription, setPreAcceptDescription] = useState<string | null>(null);
  const [preAcceptTitle, setPreAcceptTitle] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);

  async function runPolish() {
    setAiBusy(true);
    setAiError(null);
    try {
      /* The same triage engine the bulk "AI cleanup" uses: the airport,
         discipline, asset system, linked check (or a shortlist), notes and
         photo captions go in; the panel takes the wording from it. Root
         cause, impact, timeline and the check link are proposed in the
         bulk review, where each can be accepted on its own. */
      const original = (finding.description || finding.title).trim();
      const { context, shortlist } = buildTriageContext({
        airport: entityOf(entityCode).name,
        finding,
        check: linkedCheck,
        allChecks: linkedCheck ? undefined : checksAt(entityCode),
        deskNote: linkedResponse?.observation,
        photoCaptions: finding.attachments.filter((a) => a.kind === "photo" && a.caption?.trim()).map((a) => a.caption!.trim()),
        transcripts: finding.attachments.filter((a) => a.kind === "voice" && a.transcript?.trim()).map((a) => a.transcript!.trim()),
      });
      const t = parseTriage(await assist("triage", context), shortlist, original);
      if (t.finding.kind === "restates-check" || t.finding.kind === "confirmation" || t.finding.kind === "unverified-claim" || !t.finding.changed) {
        setAiError(
          t.finding.needsAuditor.length
            ? `The wording stays as written. To improve it the auditor needs to say: ${t.finding.needsAuditor.join(" · ")}`
            : "The wording is already a clear finding."
        );
      } else {
        setSuggestion(t.finding.text);
        setEditingSuggestion(false);
      }
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "The assistant is unavailable.");
    } finally {
      setAiBusy(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Sticky header + close — independent of the scrollable body below,
          so the close control is never scrolled out of reach on a long
          finding, same reasoning ReviewDetail.tsx's own sticky header
          gives for the compliance strip. */}
      <div
        className="sticky top-0 z-[2] flex shrink-0 items-center justify-between border-b px-3 py-2"
        style={{ background: "var(--panel)", borderColor: "var(--line-2)" }}
      >
        <div className="flex items-center gap-[8px]">
          {/* Close, on the LEFT of the header where it can never be pushed
              off-screen by a wide table (Sarel, 26 Nov 2026: "we need a
              close button to close the right hand panel"). */}
          <button
            type="button"
            onClick={onClose}
            className="rounded-[6px] border px-[8px] py-[3px] text-[11px] font-semibold"
            style={{ borderColor: "var(--line-2)", color: "var(--ink-2)", background: "var(--panel)" }}
          >
            ✕ Close
          </button>
          <b className="font-display text-[11.5px] font-semibold">Finding</b>
          <SaveStatusPill status={saveStatus} />
        </div>
        <div className="flex items-center gap-[6px]">
          {confirmingDelete ? (
            <>
              <span className="text-[11px] font-semibold" style={{ color: "var(--bad)" }}>
                Delete? It is kept and can be restored.
              </span>
              <button
                type="button"
                onClick={onDelete}
                className="rounded-[6px] px-[7px] py-[3px] text-[11px] font-semibold"
                style={{ background: "var(--bad)", color: "#fff" }}
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="rounded-[6px] px-[7px] py-[3px] text-[11px] font-semibold"
                style={{ color: "var(--ink-3)" }}
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              aria-label={`Delete finding: ${finding.title || finding.id}`}
              className="rounded-[6px] px-[7px] py-[3px] text-[11px] font-semibold"
              style={{ color: "var(--ink-3)" }}
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close finding panel"
            className="rounded-[6px] px-[7px] py-[3px] text-[12px] font-semibold"
            style={{ color: "var(--ink-3)" }}
          >
            ✕
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {/* COMPLIANCE, AT THE TOP (Sarel, 7 Dec 2026: "move these to the top of the
          right hand panel and make more user friendly"). Three ratings, one tap
          each, and the overall they add up to. */}
      {finding.checkId && editResponse && (
        <div data-testid="compliance-editor" className="mb-3.5 rounded-[11px] border p-2.5" style={{ borderColor: "var(--line-2)", background: "var(--panel)" }}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-[6px]">
            <span className="font-display text-[12px] font-semibold">Compliance</span>
            <ComplianceChip label="Overall" value={linkedCombined} />
          </div>
          <div className="flex flex-col gap-[8px]">
            <ComplianceEditRow label="Audit check" hint="Desk assessment" value={editResponse.compliance} onPick={(v) => editAxis("compliance", v)} allowNA />
            <ComplianceEditRow label="Inspection" hint="Site walk and review" value={linkedInspection} onPick={(v) => editAxis("inspection", v)} allowNA />
            <ComplianceEditRow
              label="Evidence"
              hint="Records supplied"
              value={editResponse.evidenceVerdict}
              shown={linkedEvidenceAxis}
              onPick={(v) => editAxis("evidence", v)}
            />
          </div>
          <div className="mt-2 text-[10.5px]" style={{ color: "var(--ink-3)" }}>
            Overall is the worst of the three. Tap a rating to set it, tap it again to clear it, and the finding&rsquo;s type follows.
          </div>
        </div>
      )}

      {/* 0 — the Type tag. GENUINELY NEW (see
          docs/capture-review/review-table-v2-discovery.md §2): neither
          issueIndex nor adHoc says whether this is a rule violation or a
          milder observation, so this is a real choice for the auditor,
          defaulting to Non-compliance — see findingTypeFor's own doc
          comment for why. Third chip added 19 Nov 2026 — same inline-
          editable set the table's own Type column now offers, so picking
          it here or there writes through the identical onChange. */}
      <div className="mb-2 font-display text-[11px] font-semibold">Type</div>
      <div className="mb-3.5 flex flex-wrap gap-[6px]">
        {(["non-compliance", "observation", "needs-evidence", "compliant"] as const).map((t) => (
          <Chip key={t} selected={type === t} onClick={() => onChange({ findingType: t })}>
            {FINDING_TYPE_LABEL[t]}
          </Chip>
        ))}
      </div>

      {/* TAGS — build prompt 8. Two independent flags, not a third Type
          option: a finding can be Critical, Safety-tagged, both or neither,
          same reasoning the Type chips above do NOT try to carry — see
          their own doc comments on Finding (types.ts). The Issues screen's
          own Critical/Safety count chips read these two fields directly. */}
      <div className="mb-2 font-display text-[11px] font-semibold">Tags</div>
      <div className="mb-3.5 flex flex-wrap gap-[6px]">
        <Chip selected={!!finding.critical} onClick={() => onChange({ critical: !finding.critical })}>
          Critical
        </Chip>
        <Chip selected={!!finding.safetyTag} onClick={() => onChange({ safetyTag: !finding.safetyTag })}>
          Safety
        </Chip>
      </div>

      {/* CITE A PROCEDURE — build prompt 9 (Library). A finding with its
          own citedDocs shows exactly those, each opening the Library card
          at that clause. A finding with none yet, but a linked check, shows
          that check's own acsaDocs as a read-only SUGGESTION ("from CHECK-
          ID", never silently treated as the finding's own citation — see
          Finding.citedDocs' doc comment in types.ts) with one tap to adopt
          it. Either way "Cite a procedure" opens the same Library-backed
          search to add another. */}
      <div className="mb-2 font-display text-[11px] font-semibold">Procedure</div>
      <div className="mb-3.5">
        {finding.citedDocs && finding.citedDocs.length > 0 ? (
          <div className="mb-1.5 flex flex-wrap gap-[6px]">
            {finding.citedDocs.map((ref, i) => (
              <Chip
                key={`${ref.doc}-${ref.clause ?? i}`}
                onClick={() =>
                  ref.doc &&
                  router.push(
                    `/library?doc=${encodeURIComponent(ref.doc)}${ref.clause ? `&clause=${encodeURIComponent(ref.clause)}` : ""}`
                  )
                }
                title="Open in Library"
              >
                {docRefLabel(ref)}
                <span
                  role="button"
                  aria-label={`Remove citation ${docRefLabel(ref)}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange({ citedDocs: finding.citedDocs!.filter((_, j) => j !== i) });
                  }}
                  className="ml-1"
                >
                  ×
                </span>
              </Chip>
            ))}
          </div>
        ) : linkedCheck && linkedCheck.acsaDocs.length > 0 ? (
          <div className="mb-1.5 text-[11px]" style={{ color: "var(--ink-3)" }}>
            Not cited yet. Suggested from {linkedCheck.id}:{" "}
            {linkedCheck.acsaDocs.map((d) => docRefLabel(d)).join("; ")}
            <button
              type="button"
              onClick={() => onChange({ citedDocs: linkedCheck.acsaDocs })}
              className="ml-1.5 font-semibold underline"
              style={{ color: "var(--acc)" }}
            >
              Use these
            </button>
          </div>
        ) : (
          <div className="mb-1.5 text-[11px]" style={{ color: "var(--ink-4)" }}>
            Not cited yet.
          </div>
        )}
        {procPickerOpen ? (
          <div className="rounded-[11px] border p-2" style={{ borderColor: "var(--line-2)" }}>
            <input
              autoFocus
              value={procQuery}
              onChange={(e) => setProcQuery(e.target.value)}
              placeholder="Search by code, title or wording"
              aria-label="Search procedures to cite"
              className="mb-1.5 w-full rounded-[8px] border px-2 py-[6px] text-[12px]"
              style={{ borderColor: "var(--line-2)", background: "var(--panel)" }}
            />
            <div className="max-h-[160px] overflow-y-auto">
              {ALL_PROCEDURES.filter((p) => procedureMatches(p, procQuery))
                .slice(0, 20)
                .map((p) => (
                  <button
                    key={p.doc}
                    type="button"
                    disabled={!!finding.citedDocs?.some((d) => d.doc === p.doc)}
                    onClick={() => {
                      if (finding.citedDocs?.some((d) => d.doc === p.doc)) return;
                      onChange({ citedDocs: [...(finding.citedDocs ?? []), { doc: p.doc, title: p.title, clause: null }] });
                      setProcPickerOpen(false);
                      setProcQuery("");
                    }}
                    className="block w-full rounded-[6px] px-1.5 py-1 text-left text-[11.5px] hover:bg-[var(--sunken)]"
                  >
                    <span className="font-mono text-[10px]" style={{ color: "var(--ink-4)" }}>
                      {p.doc}
                    </span>{" "}
                    {p.title}
                  </button>
                ))}
              {ALL_PROCEDURES.filter((p) => procedureMatches(p, procQuery)).length === 0 && (
                <div className="px-1.5 py-1 text-[11px]" style={{ color: "var(--ink-4)" }}>
                  No procedure matches.
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => { setProcPickerOpen(false); setProcQuery(""); }}
              className="mt-1.5 text-[10.5px] font-semibold underline"
              style={{ color: "var(--ink-3)" }}
            >
              Close
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setProcPickerOpen(true)}
            className="text-[10.5px] font-semibold underline"
            style={{ color: "var(--acc)" }}
          >
            Cite a procedure
          </button>
        )}
      </div>

      {/* HEADLINE — Sarel: "it now left the old note and the new note, it
          should only have my corrected note, not the original voice
          transcription." The table's Finding cell shows this (bold) and
          Notes/description (muted) below it as two deliberately different
          things everywhere ELSE — but a finding raised from a walk
          capture or an import can carry the raw, unedited transcript as
          its title, with no human headline ever written over it, and
          until now nothing here let that be fixed: only Notes was
          editable. Clear this box out and the table's own
          `description !== title` check stops printing an old line that
          the new Notes text was meant to replace. */}
      <label className="mb-3.5 block">
        <span className="label-xs">Headline</span>
        <input
          type="text"
          value={finding.title}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder="A short headline for this finding"
          className="mt-1 w-full rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        />
      </label>

      {/* PRIORITY 4 — "Linked to", same label EvidenceReviewPanel's own
          hierarchy editor already uses for the same three levels, so a
          reviewer who has seen one recognises the other. Discipline is
          required; Asset system and Audit check both offer "General". */}
      <div className="mb-2 font-display text-[11px] font-semibold">Linked to</div>
      <label className="mb-2 block">
        <span className="label-xs">Discipline</span>
        <select
          value={finding.discipline}
          onChange={(e) => onDisciplineChange(e.target.value)}
          className="mt-1 w-full rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        >
          {disciplineOptions.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <label className="mb-2 block">
        <span className="label-xs">Asset system</span>
        <select
          value={finding.system || ""}
          onChange={(e) => onSystemChange(e.target.value)}
          className="mt-1 w-full rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        >
          <option value="">General (no asset system)</option>
          {systemOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label className="mb-3.5 block">
        <span className="label-xs">Audit check</span>
        <select
          value={finding.checkId ?? ""}
          onChange={(e) => onChange({ checkId: e.target.value || null })}
          className="mt-1 w-full rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        >
          <option value="">General (no audit check)</option>
          {checkOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.requirement.slice(0, 80)}
            </option>
          ))}
        </select>
      </label>

      {/* TIMELINE — the one selector the table's own inline <select> had
          that this drawer didn't. Single-select, same reasoning
          ReviewRiskTable's own Timeline cell gives: a finding is remedied
          on ONE of these, not several. */}
      <label className="mb-3.5 block">
        <span className="label-xs">Timeline</span>
        <select
          value={finding.timeline ?? ""}
          onChange={(e) => onChange({ timeline: e.target.value || undefined })}
          className="mt-1 w-full rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        >
          <option value="">—</option>
          {TIMELINES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>

      {/* RISK RATING — Severity (A-E), Likelihood (1-5) and the calculated 5x5
          Priority. Edited here and nowhere else: the table has no Sev/Lik/
          Priority columns any more. Saves on change like every other field. */}
      <div className="mb-3.5 rounded-[10px] border p-3" style={{ borderColor: "var(--line-2)" }}>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-display text-[11px] font-semibold">Risk rating</span>
          <span className="inline-flex items-center gap-[6px] text-[11px]" style={{ color: "var(--ink-3)" }}>
            Priority <PriorityBadge f={finding} />
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="label-xs">Severity</span>
            <RiskSelect full kind="severity" finding={finding} onChange={onChange} />
          </label>
          <label className="block">
            <span className="label-xs">Likelihood</span>
            <RiskSelect full kind="likelihood" finding={finding} onChange={onChange} />
          </label>
        </div>
        <div className="mt-1.5 text-[11px]" style={{ color: "var(--ink-3)" }}>
          {priorityFor(finding)?.label ?? "Pick a severity and a likelihood to calculate the priority."}
        </div>
      </div>

      {/* PRIORITY 4/7 — notes, photos and recordings this finding carries
          itself, clearly labelled as THIS finding's own capture (not the
          linked check's — Response.attachments is a separate pool, see
          Finding.attachments' own doc comment in types.ts). The
          description is editable here (PRIORITY 7 needs an ordinary field
          for "Suggest wording" to improve); attachments stay read-only —
          editing a finding's own photo/voice capture happens wherever it
          was raised, this panel only shows it. */}
      <div className="mb-3.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-display text-[11px] font-semibold">
            Notes, photos &amp; recordings — this finding
          </span>
          {aiOn && (
            <AiSuggestButton
              disabled={!finding.description.trim() || aiBusy}
              busy={aiBusy}
              onRun={() => void runPolish()}
            />
          )}
        </div>
        {/* 16 Nov 2026 — only labelled "Original" while there is something
            to compare it against (a pending suggestion, or wording just
            accepted and still revertible) — the rest of the time this is
            simply the description field, same as always. */}
        {(suggestion || preAcceptDescription !== null) && (
          <div className="label-xs mb-1" style={{ color: "var(--ink-4)" }}>
            {preAcceptDescription !== null ? "Current (AI wording applied)" : "Original"}
          </div>
        )}
        <textarea
          value={finding.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="What was found, in the auditor's own words…"
          className="mb-2 min-h-[72px] w-full resize-y rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        />
        {/* REVERT, AND THE "COMBINED" VIEW — Sarel: "have the option to
            toggle between original notes and AI cleaned notes... maybe
            also an option to see the combination of the two... if needed,
            revert back to the old notes." Shown only while
            preAcceptDescription holds something (set by Accept below,
            cleared by Revert or Dismiss) — a quiet strip, not a second
            suggestion card, since by this point the auditor already
            decided once. "Show original" expands the exact text Accept
            overwrote, right here, so "current" and "original" are both on
            screen together — the combined view — without a diff
            renderer. Revert calls the SAME onChange every other edit here
            uses, with that remembered text. */}
        {preAcceptDescription !== null && (
          <div
            className="mb-2 rounded-[8px] border p-2.5 text-[11.5px]"
            style={{ borderColor: "var(--line-2)", background: "var(--sunken)" }}
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span style={{ color: "var(--ink-3)" }}>
                AI wording applied to this finding&rsquo;s notes.
              </span>
              <div className="flex shrink-0 gap-[6px]">
                <button
                  type="button"
                  onClick={() => setShowOriginal((v) => !v)}
                  className="text-[10.5px] font-semibold underline"
                  style={{ color: "var(--ink-2)" }}
                >
                  {showOriginal ? "Hide original" : "Show original"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ description: preAcceptDescription, ...(preAcceptTitle !== null ? { title: preAcceptTitle } : {}) });
                    setPreAcceptDescription(null);
                    setPreAcceptTitle(null);
                    setShowOriginal(false);
                  }}
                  className="text-[10.5px] font-semibold underline"
                  style={{ color: "var(--bad)" }}
                >
                  Revert
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreAcceptDescription(null);
                    setShowOriginal(false);
                  }}
                  aria-label="Dismiss — keep the AI wording, stop offering to revert"
                  className="text-[10.5px]"
                  style={{ color: "var(--ink-4)" }}
                >
                  ✕
                </button>
              </div>
            </div>
            {showOriginal && (
              <p className="whitespace-pre-wrap" style={{ color: "var(--ink-3)" }}>
                {preAcceptDescription || <em>(was blank)</em>}
              </p>
            )}
          </div>
        )}
        {aiError && (
          <p role="alert" className="mb-2 text-[11px] font-semibold" style={{ color: "var(--bad)" }}>
            {aiError}
          </p>
        )}
        {/* PRIORITY 7 — "Every AI change must be a proposal requiring
            review and approval. Rejection leaves the original untouched."
            Exact same ephemeral Accept/Edit/Reject shape
            EvidenceReviewPanel.tsx already uses for its own suggestions —
            nothing here is written until Accept; Reject only clears this
            local state. */}
        {suggestion && (
          <div
            className="mb-2 rounded-[8px] border p-2.5 text-[12px]"
            style={{ background: "var(--panel)", borderColor: "var(--line-2)" }}
          >
            <div className="label-xs mb-1" style={{ color: "var(--ink-3)" }}>
              Suggested wording · yours to accept, edit or reject
            </div>
            {editingSuggestion ? (
              <textarea
                value={suggestionEditText}
                onChange={(e) => setSuggestionEditText(e.target.value)}
                rows={3}
                aria-label="Edit the suggestion before accepting"
                className="mb-2 w-full resize-y rounded-[6px] border px-2 py-1.5 text-[12px]"
                style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
              />
            ) : (
              <p className="mb-2 whitespace-pre-wrap">{suggestion}</p>
            )}
            <div className="flex gap-[6px]">
              <button
                type="button"
                onClick={() => {
                  /* The revert strip's own compare point — what Accept is
                     about to overwrite, remembered before it's gone. */
                  setPreAcceptDescription(finding.description);
                  setPreAcceptTitle(finding.title);
                  setShowOriginal(false);
                  onChange(wordingPatch(finding, editingSuggestion ? suggestionEditText : suggestion));
                  setSuggestion(null);
                  setEditingSuggestion(false);
                }}
                className="rounded-[6px] px-[9px] py-[5px] text-[11px] font-semibold"
                style={{ background: "var(--acc)", color: "#fff" }}
              >
                Accept
              </button>
              {!editingSuggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSuggestion(true);
                    setSuggestionEditText(suggestion);
                  }}
                  className="rounded-[6px] border px-[9px] py-[5px] text-[11px] font-semibold"
                  style={{ borderColor: "var(--line-2)", color: "var(--ink-2)" }}
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSuggestion(null);
                  setEditingSuggestion(false);
                }}
                className="rounded-[6px] px-[9px] py-[5px] text-[11px] font-semibold"
                style={{ color: "var(--bad)" }}
              >
                Reject
              </button>
            </div>
          </div>
        )}
        {/* PHOTO GALLERY — Sarel, 27 Nov 2026: the drawer is where photos
            are viewed large, deleted and added (the table row only shows a
            36px thumbnail with a count). Capture and Upload both add to this
            finding; Remove is on each photo. */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="font-display text-[11px] font-semibold" style={{ color: "var(--ink-3)" }}>
            Photos &amp; notes &middot; {finding.attachments.length}
          </span>
          <span className="flex items-center gap-[6px]">
            <PhotoButton
              compact
              className="min-h-[34px] w-[34px] justify-center"
              onCaptured={(m) => addFindingAttachment(finding.id, { ...m, createdBy: auditor })}
            />
            <PhotoButton
              compact
              fromLibrary
              className="min-h-[34px] w-[34px] justify-center"
              onCaptured={(m) => addFindingAttachment(finding.id, { ...m, createdBy: auditor })}
            />
          </span>
        </div>
        {inspectId && (() => {
          const items = finding.attachments
            .filter((a) => a.kind === "photo")
            .map((a) => ({ attachment: a, system: finding.system || "General", summary: finding.title || finding.description || "", fallbackAt: finding.createdAt }));
          const at = items.findIndex((x) => x.attachment.id === inspectId);
          if (items.length === 0) return null;
          return (
            <PhotoLightbox
              photos={items}
              index={Math.max(0, at)}
              onIndex={(i) => setInspectId(items[i].attachment.id)}
              onClose={() => setInspectId(null)}
              entityCode={entityCode}
              visitId={visitId}
            />
          );
        })()}
        {finding.attachments.length > 0 && (
          <AttachmentStrip
            attachments={finding.attachments}
            thumbSize={132}
            largePhotos
            onInspect={(id) => setInspectId(id)}
            onRemove={(id) => removeFindingAttachment(finding.id, id)}
            onUpdate={(id, p) => updateFindingAttachment(finding.id, id, p)}
          />
        )}
      </div>

      {/* PRIORITY 4 — "compliance assessments, clearly identifying their
          source." Omitted entirely with no checkId: there is no check-
          level compliance to show. Read-only summary, never a second
          place to edit it — "Open" hands off to the real screen. */}
      {finding.checkId && linkedResponse && (
        <div className="mb-3.5 rounded-[11px] border p-2.5" style={{ borderColor: "var(--line-2)" }}>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-display text-[11px] font-semibold">From linked audit check</span>
            <button
              type="button"
              onClick={() => onOpenCheck(finding.checkId!)}
              className="text-[10.5px] font-semibold underline"
              style={{ color: "var(--acc)" }}
            >
              Open check
            </button>
          </div>
          {linkedCheck && (
            <div className="mb-1.5 text-[11px]" style={{ color: "var(--ink-3)" }}>
              {linkedCheck.requirement.slice(0, 110)}
            </div>
          )}
          {/* The desk note and what the evidence shows used to print in the
              table's Finding cell; with the rows compacted (Sarel, 27 Nov 2026)
              they are read here instead. */}
          {linkedResponse.observation && (
            <div className="mb-1.5 text-[11px]" style={{ color: "var(--ink-2)" }}>
              <span className="font-semibold">Desk note: </span>
              {linkedResponse.observation}
            </div>
          )}
          {linkedResponse.evidenceProves && (
            <div className="text-[11px]" style={{ color: "var(--ink-2)" }}>
              <span className="font-semibold">Evidence shows: </span>
              {linkedResponse.evidenceProves}
            </div>
          )}
        </div>
      )}

      {/* ACSA CLAUSE, TAP TO READ — build prompt 9 (Library). Independent
          of linkedResponse's own current-visit gate just above: the
          citation is a property of the CHECK, not of this visit's
          response, so it shows for a finding carried from an earlier
          visit too. */}
      {linkedCheck && linkedCheck.acsaDocs.length > 0 && (
        <div className="mb-3.5 flex flex-wrap items-center gap-[6px]">
          <span className="text-[11px]" style={{ color: "var(--ink-3)" }}>
            ACSA clause ·
          </span>
          {linkedCheck.acsaDocs.map((d, i) =>
            d.doc ? (
              <button
                key={`${d.doc}-${d.clause ?? i}`}
                type="button"
                onClick={() =>
                  router.push(
                    `/library?doc=${encodeURIComponent(d.doc!)}${d.clause ? `&clause=${encodeURIComponent(d.clause)}` : ""}`
                  )
                }
                className="text-[11px] font-semibold underline"
                style={{ color: "var(--acc)" }}
              >
                {docRefLabel(d)}
              </button>
            ) : null
          )}
        </div>
      )}

      {/* 4 — Impact areas. Zero or more, same chip-toggle shape as root
          cause categories below. */}
      <div className="mb-2 font-display text-[11px] font-semibold">Impact areas</div>
      <div className="mb-3.5 flex flex-wrap gap-[5px]">
        {IMPACT_AREAS.map((area) => (
          <Chip
            key={area}
            selected={(finding.impactAreas ?? []).includes(area)}
            onClick={() => onChange({ impactAreas: toggleMulti(finding.impactAreas, area) })}
          >
            {area}
          </Chip>
        ))}
        {(finding.impactAreas ?? []).length === 0 && (
          <span className="text-[11px]" style={{ color: "var(--ink-4)" }}>
            None selected
          </span>
        )}
      </div>

      {/* 5 — Root cause categories, then the note, then Confirmed. */}
      <div className="mb-2 font-display text-[11px] font-semibold">Root cause categories</div>
      <div className="mb-2 flex flex-wrap gap-[5px]">
        {ROOT_CAUSES.map((rc) => (
          <Chip
            key={rc}
            selected={(finding.rootCauseCategories ?? []).includes(rc)}
            onClick={() =>
              onChange({ rootCauseCategories: toggleMulti(finding.rootCauseCategories, rc) })
            }
          >
            {rc}
          </Chip>
        ))}
        {(finding.rootCauseCategories ?? []).length === 0 && (
          <span className="text-[11px]" style={{ color: "var(--ink-4)" }}>
            None selected
          </span>
        )}
      </div>

      <label className="mb-2 block">
        <span className="label-xs">Possible root cause / contributing factor</span>
        <textarea
          value={finding.rootCauseNote ?? ""}
          onChange={(e) => onChange({ rootCauseNote: e.target.value })}
          placeholder="What might be behind this…"
          className="mt-1 min-h-[64px] w-full resize-y rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        />
      </label>

      <label className="flex min-h-[32px] items-center gap-2 text-[12px]" style={{ color: "var(--ink-2)" }}>
        <input
          type="checkbox"
          checked={!!finding.rootCauseConfirmed}
          onChange={(e) => onChange({ rootCauseConfirmed: e.target.checked })}
          className="h-[16px] w-[16px]"
        />
        Confirmed with airport
        {finding.rootCauseConfirmed ? (
          <Pill tone="good">Confirmed</Pill>
        ) : (
          <Pill tone="neutral">Not confirmed</Pill>
        )}
      </label>

      {/* ACTION & IMPROVEMENT PLAN — Sarel: "Add an option to add action
          and improvement plan for any row in the root cause table. This
          will be the action plan for the airports to improve the asset
          assurance." Deliberately a separate field from the root cause
          note just above: that is what caused the finding, this is what
          the airport will DO about it — the same distinction
          findingRiskFieldsFor's own doc comment (sharepoint.ts) draws
          before aggregating the two onto the hazard's portal row
          separately. Mirrors the table's own ActionPlanCell, same direct
          binding, no separate Save button. */}
      <label className="mb-3.5 block">
        <span className="label-xs">Action &amp; improvement plan</span>
        <textarea
          value={finding.actionPlan ?? ""}
          onChange={(e) => onChange({ actionPlan: e.target.value })}
          placeholder="What the airport will do to close this out…"
          className="mt-1 min-h-[64px] w-full resize-y rounded-[8px] border px-2.5 py-2 text-[12.5px] outline-none focus:border-[var(--acc)]"
          style={{ background: "var(--sunken)", borderColor: "var(--line-2)" }}
        />
      </label>

      <EvidenceSection finding={finding} />
      </div>
    </div>
  );
}

/** REVIEW TABLE V2 — evidence at any level of the hierarchy, from this
 *  finding's own panel. See docs/capture-review/review-table-v2-discovery.md
 *  §3: "reusing the same EvidenceItem record and the real /evidence page's
 *  own request-creation logic — not a second, parallel evidence-request
 *  mechanism." This does not re-implement that form: it mints a stub record
 *  with the SAME store action `/evidence`'s own "Log it" button calls
 *  (`addEvidenceItem`), seeded with whichever of this finding's
 *  discipline/system/check the auditor picked, then hands off to the real
 *  page — deep-linked straight to the new row — to fill in who it was asked
 *  of, medium, custody and the rest. */
function EvidenceSection({ finding }: { finding: Finding }) {
  const router = useRouter();
  const items = useEvidenceItems();
  const addEvidenceItem = useStore((s) => s.addEvidenceItem);

  /* Scoped to whichever of this finding's three levels an item was raised
     against — a document bearing on the whole discipline is just as
     relevant here as one bearing on this exact check. */
  const scoped = items.filter(
    (e) =>
      (!!finding.checkId && e.checkIds.includes(finding.checkId)) ||
      (!!finding.system && e.system === finding.system) ||
      (!!finding.discipline && e.discipline === finding.discipline)
  );

  const request = (seed: { discipline?: string; system?: string; checkIds?: string[] }, label: string) => {
    const id = addEvidenceItem(`Evidence for ${finding.title || label}`, seed);
    router.push(`/evidence?open=${id}`);
  };

  return (
    <div className="mt-4 border-t pt-3.5" style={{ borderColor: "var(--line-2)" }}>
      <div className="mb-2 font-display text-[11px] font-semibold">Evidence</div>

      {scoped.length === 0 ? (
        <div className="mb-2 text-[11px]" style={{ color: "var(--ink-4)" }}>
          Nothing requested yet for this check, asset system or discipline.
        </div>
      ) : (
        <div className="mb-2 flex flex-col gap-[4px]">
          {scoped.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => router.push(`/evidence?open=${e.id}`)}
              className="flex items-center justify-between gap-2 rounded-[8px] border px-2 py-[6px] text-left text-[11px]"
              style={{ background: "var(--panel)", borderColor: "var(--line-2)" }}
            >
              <span className="min-w-0">
                <span className="block truncate">{e.title || e.id}</span>
                {(() => {
                  const comment = [e.analysisNote, e.insufficientReason, e.unavailableReason]
                    .filter((t) => t && t.trim())
                    .join(" \u00b7 ");
                  return comment ? (
                    <span className="mt-[2px] line-clamp-3 block whitespace-normal text-[10.5px]" style={{ color: "var(--ink-3)" }}>
                      {comment}
                    </span>
                  ) : null;
                })()}
              </span>
              <Pill tone={trackingStage(e) === "analysis" ? "good" : trackingStage(e) === "received" ? "good" : trackingStage(e) === "requested" ? "warn" : "neutral"}>
                {TRACKING_LABEL[trackingStage(e)]}
              </Pill>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-[6px]">
        {finding.checkId && (
          <SmallBtn onClick={() => request({ checkIds: [finding.checkId!] }, "this check")}>
            Request for this check
          </SmallBtn>
        )}
        {finding.system && (
          <SmallBtn onClick={() => request({ system: finding.system }, finding.system)}>
            Request for {finding.system}
          </SmallBtn>
        )}
        {finding.discipline && (
          <SmallBtn onClick={() => request({ discipline: finding.discipline }, finding.discipline)}>
            Request for {finding.discipline} (discipline)
          </SmallBtn>
        )}
      </div>
    </div>
  );
}

/** PRIORITY 4 — one cell of the linked-check compliance summary. Read-only,
 *  same COMPLIANCE_TONE/COMPLIANCE_LABEL convention as ReviewDetail.tsx's
 *  own StatusCell (not imported — that component is local to its file),
 *  rendered as a Pill since this is a summary card, not the sticky strip. */
/** PRIORITY 7 — the button that kicks off a "polish" suggestion. A small,
 *  ordinary button rather than Btn (ui/primitives.tsx's bigger control) —
 *  this sits beside a section label, not in a toolbar. */
function AiSuggestButton({
  disabled,
  busy,
  onRun,
}: {
  disabled: boolean;
  busy: boolean;
  onRun: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onRun}
      title={
        disabled && !busy
          ? "Type something first — there is nothing to improve yet."
          : "Checks grammar and technical phrasing, and rewrites in terms that answer the linked audit check's own ACSA requirement — one proposal, yours to accept, edit or reject."
      }
      className="rounded-[6px] px-[8px] py-[3px] text-[10.5px] font-semibold disabled:opacity-40"
      style={{ color: "var(--acc)" }}
    >
      ✦ {busy ? "Thinking…" : "Suggest wording"}
    </button>
  );
}

type ComplianceAxis = "compliance" | "inspection" | "evidence";

/** Worst of the four verdicts on one audit check: the Checks screen's, the
 *  Inspection walk's, the Evidence axis and the reviewer's site inspection. */
function overallCompliance(
  compliance: Compliance | null,
  field: Compliance | null,
  evidence: Compliance | null,
  site: Compliance | null
): Compliance | null {
  return reviewCombinedCompliance(reviewCombinedCompliance(compliance, evidence, site), field, null);
}

/** What the finding's type becomes when the overall compliance changes.
 *  Observations are left alone; nothing answered yet changes nothing. */
function typeForOverall(overall: Compliance | null, current: Finding["findingType"]): Finding["findingType"] | null {
  if (!overall || current === "observation") return null;
  if (overall === "NC") return "non-compliance";
  if (overall === "NV") return "needs-evidence";
  if (overall === "OBS") return "observation";
  return "compliant";
}

/** One editable rating as a row of four equal buttons: tap to set, tap again to clear. */
function ComplianceEditRow({
  label,
  hint,
  value,
  shown,
  onPick,
  allowNA = false,
}: {
  label: string;
  hint?: string;
  value: Compliance | null;
  /** The effective value when it differs from what is stored (Evidence is the worst of the verdict and the rated evidence items). */
  shown?: Compliance | null;
  onPick: (v: Compliance | null) => void;
  allowNA?: boolean;
}) {
  const opts: { key: Compliance; short: string }[] = [
    { key: "C", short: "Compliant" },
    { key: "NV", short: "Needs evidence" },
    { key: "NC", short: "Non-compliant" },
    { key: "OBS", short: "Observation" },
    ...(allowNA ? [{ key: "N/A" as Compliance, short: "N/A" }] : []),
  ];
  const tone: Record<Compliance, string> = { C: "#1F7A4D", NC: "#B3261E", NV: "#8A5A00", OBS: "#2F4BB0", "N/A": "#5B5570" };
  return (
    <div role="group" aria-label={label}>
      <div className="mb-[3px] flex items-baseline gap-[6px]">
        <span className="text-[11.5px] font-semibold" style={{ color: "var(--ink-1)" }}>{label}</span>
        {hint && <span className="text-[10px]" style={{ color: "var(--ink-4)" }}>{hint}</span>}
      </div>
      <div className="flex gap-[4px]">
        {opts.map((o) => {
          const on = value === o.key;
          return (
            <button
              key={o.key}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(on ? null : o.key)}
              className="min-w-0 flex-1 whitespace-nowrap rounded-[7px] border px-[4px] py-[6px] text-[10.5px] font-semibold"
              style={{ borderColor: on ? tone[o.key] : "var(--line-2)", background: on ? tone[o.key] : "var(--panel)", color: on ? "#fff" : "var(--ink-2)" }}
            >
              {o.short}
            </button>
          );
        })}
      </div>
      {shown !== undefined && shown !== value && shown && (
        <div className="mt-[2px] text-[10px]" style={{ color: "var(--ink-3)" }}>counted as {COMPLIANCE_LABEL[shown]} (from rated evidence items)</div>
      )}
    </div>
  );
}

function ComplianceChip({ label, value }: { label: string; value: Compliance | null }) {
  return (
    <Pill tone={value ? COMPLIANCE_TONE[value] : "neutral"}>
      {label}: {value ? COMPLIANCE_LABEL[value] : "Not set"}
    </Pill>
  );
}

function SmallBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[8px] border px-[9px] py-[6px] text-[10.5px] font-semibold"
      style={{ background: "var(--panel)", borderColor: "var(--line-2)", color: "var(--ink-2)" }}
    >
      {children}
    </button>
  );
}

