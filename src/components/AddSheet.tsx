"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/ui/Sheet";
import { IconActivity, IconClipboard } from "@/components/ui/icons";
import { PhotoButton, VoiceNoteButton } from "@/components/Capture";
import type { PhotoCapture, VoiceCapture } from "@/components/Capture";
import { useStore } from "@/lib/store";
import { carryMediaToRaiseForm } from "@/components/RaiseFindingSheet";

/** THE + SHEET — build prompt 5, 21 Nov 2026: "one '+' button on Checks,
 *  Evidence, Walk and Issues opens the same sheet... The context is
 *  pre-filled from where it was opened: check id, asset system, discipline,
 *  shown as chips. Nothing already known is asked again."
 *
 *  THE ISSUE AND EVIDENCE OPTIONS DELIBERATELY DO NOT BUILD NEW SCREENS.
 *  The spec reads "Evidence opens the evidence request for that check (see
 *  prompt 6)" and "Issue opens the issue form (see prompt 8)" — but prompts
 *  6 (Evidence screen redesign) and 8 (Issues screen) have not been built
 *  yet; they come later in this sequence. So this sheet's job is narrower
 *  than it looks: build the ONE unified entry point and its context object,
 *  and wire its four options to whatever already does that job TODAY —
 *  `addEvidenceItem` + the `/evidence?open=` deep link (the same pattern
 *  `ReviewRiskPanel.tsx`'s own "Request for this check" button already
 *  uses) for Evidence, and the existing `RaiseFindingSheet` for Issue (a
 *  non-compliance IS every Finding in this schema today — the
 *  Observation/Non-compliance split and Critical/Safety tags the spec
 *  describes are new fields that belong to prompt 8's own schema work, not
 *  this one). When prompt 6 and prompt 8 land, they replace what is BEHIND
 *  these two options; this sheet's own outer contract (its props, its four
 *  options) does not need to change for that.
 *
 *  REPLACES, PER THE SPEC, "the Raise a finding screen, EvidenceQuickCapture
 *  entry points and Inspection's photo button" — but "keep their code
 *  reachable until prompt 10 removes the old routes" is a direct
 *  instruction that prompt 10 owns deleting them, not this one. So this
 *  sheet is added as a NEW, additional entry point on all four screens;
 *  the old entry points (the /raise nav item, RaiseFindingSheet's own
 *  "Raise a finding" button on Findings, EvidenceQuickCapture on Review,
 *  Inspection's toolbar PhotoButton) are left completely untouched here —
 *  a smaller, safer, more reviewable change than rewiring four already
 *  heavily-tested screens' existing flows in the same PR that introduces
 *  the new one, and field/page.tsx in particular is the 2,700-line screen
 *  prompt 7 replaces wholesale in two prompts' time.
 *
 *  PHOTO AND VOICE NOTE, WITH NO CHECK IN CONTEXT: "attach... to the asset
 *  system in context" is new ground — no existing record both requires no
 *  description AND is addressable by just a system name (AdHocItem's own
 *  `description` is required; it is a walk-FINDING record, not a bare
 *  attachment). The closest honest fit, with no schema change at all, is
 *  the existing unassigned `Capture` tray (`addCapture`) that Inspection's
 *  own toolbar photo button already writes to — its `area` field is
 *  already free text, so a known system name pre-fills it instead of
 *  "Unspecified", and the photo still shows exactly where Inspection's
 *  tray already shows every unassigned capture, to be matched to a
 *  specific check later via the same `assignCapture` flow that exists
 *  today. Nothing new is invented; the only change from today's behaviour
 *  is which text goes in `area`. */
const SECTION_HEAD = "mb-[2px] text-[11px] font-semibold uppercase tracking-[0.06em]";
const SECTION_NOTE = "mb-2 text-[12px]";
const SECTION_COLOR = { color: "var(--ink-3)" } as const;
/* Same size for every tile: icon over label, 84px, never stretched. */
const TILE = "!h-[84px] !flex-none !flex-col !gap-[6px] !text-[13px] w-full";
const TILE_WIDE = "!h-[56px] !flex-none w-full";

function ChoiceRow({
  icon,
  title,
  note,
  onClick,
  testId,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="flex min-h-[64px] w-full items-center gap-3 rounded-[14px] border px-4 py-3 text-left transition-[var(--t)] active:translate-y-[1px]"
      style={{ background: "var(--surface, var(--bg))", borderColor: "var(--line)" }}
    >
      <span
        className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-[10px]"
        style={{ background: "var(--bg)", color: "var(--ink-2)" }}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold">{title}</span>
        <span className="block text-[12px]" style={{ color: "var(--ink-3)" }}>
          {note}
        </span>
      </span>
    </button>
  );
}

export default function AddSheet({
  open,
  onClose,
  onRaiseIssue,
  onEvidenceCreated,
  presetCheckId,
  presetSystem,
  presetDiscipline,
}: {
  open: boolean;
  onClose: () => void;
  /** Prompt 5 does not build the issue form — this opens whatever the
   *  caller already uses to raise one (RaiseFindingSheet today). Takes no
   *  context: the caller gives RaiseFindingSheet the SAME presetCheckId/
   *  presetSystem/presetDiscipline it gave this sheet, at the same call
   *  site — a single source for that context, not two that could drift.
   *  (Code review on this branch caught an earlier version that handed a
   *  ctx object here which every caller then silently discarded.) */
  onRaiseIssue: () => void;
  /** When the + sheet is opened FROM the Evidence screen itself, navigating
   *  to `/evidence?open=` does nothing: useFormsHubDeepLink (lib/deepLink.ts)
   *  reads the query string in a mount-only effect, and a same-route
   *  `router.push` does not remount the page or re-run it — the new item
   *  would be created and then never open (code review on this branch
   *  caught this). Evidence's own page passes its `setOpenId` here to open
   *  the new item directly instead; everywhere else, where the + sheet is
   *  opened from a DIFFERENT route, the deep link still does the job (a
   *  fresh mount of /evidence runs that effect for the first time). */
  onEvidenceCreated?: (id: string) => void;
  presetCheckId?: string;
  presetSystem?: string;
  presetDiscipline?: string;
}) {
  const addEvidenceItem = useStore((s) => s.addEvidenceItem);
  const addLibraryPhoto = useStore((s) => s.addLibraryPhoto);
  /* How many photographs this sheet has kept in the library since it opened,
     so several can be taken in a row without the sheet closing between them. */
  const [kept, setKept] = useState(0);
  const router = useRouter();

  /* A photo or voice note starts a finding: it opens the full raise form
     (discipline, asset system, check, text, type, tags, more photos, voice)
     with the capture already attached — it is no longer saved on its own and
     closed (Sarel, 26 Nov 2026). */
  function handleMedia(m: PhotoCapture | VoiceCapture) {
    carryMediaToRaiseForm(m);
    onClose();
    onRaiseIssue();
  }

  /* JUST KEEP THE PHOTOGRAPH — Sarel, 28 Nov 2026: "there might be instances
     where you just want to take a photo, but it's not necessarily
     non-compliance." It goes into the photo library tagged with whatever
     context this sheet was opened with (check, asset system, discipline), and
     the sheet stays open for the next one. Nothing is asked and nothing is
     raised; it can become a finding later from Raise a finding → From photo
     library. */
  function handleKeep(m: PhotoCapture | VoiceCapture) {
    if (m.kind !== "photo") return;
    addLibraryPhoto(m, {
      discipline: presetDiscipline,
      system: presetSystem,
      checkId: presetCheckId ?? null,
    });
    setKept((n) => n + 1);
  }

  function handleEvidence() {
    const label = presetCheckId ?? presetSystem ?? presetDiscipline ?? "this audit";
    const id = addEvidenceItem(`Evidence for ${label}`, {
      /* Conditionally spread, not `checkIds: presetCheckId ? [presetCheckId]
         : undefined` — addEvidenceItem's own default shape only applies a
         field when the seed does not mention its key at all (`...seed` after
         the defaults); an explicit `undefined` would still overwrite
         `checkIds: []` with `undefined`. */
      ...(presetCheckId ? { checkIds: [presetCheckId] } : {}),
      ...(presetSystem ? { system: presetSystem } : {}),
      ...(presetDiscipline ? { discipline: presetDiscipline } : {}),
    });
    onClose();
    if (onEvidenceCreated) {
      onEvidenceCreated(id);
    } else {
      router.push(`/evidence?open=${id}`);
    }
  }

  function handleIssue() {
    onClose();
    onRaiseIssue();
  }

  const hasContext = Boolean(presetCheckId || presetSystem || presetDiscipline);

  return (
    <Sheet
      open={open}
      onClose={() => {
        setKept(0);
        onClose();
      }}
      title="Add"
      subtitle="Choose what you are adding."
      badges={
        hasContext ? (
          <>
            {presetCheckId && <span>{presetCheckId}</span>}
            {presetCheckId && (presetSystem || presetDiscipline) && <span>·</span>}
            {presetSystem && <span>{presetSystem}</span>}
            {presetSystem && presetDiscipline && <span>·</span>}
            {presetDiscipline && <span>{presetDiscipline}</span>}
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-5" data-testid="add-sheet-body">
        {/* The big buttons carry `flex-1` for the toolbars they were built
            for; in a grid cell that is harmless, but `!flex-none` and a fixed
            height keep every tile the same size wherever the sheet is used. */}
        <section aria-labelledby="add-capture">
          <h3 id="add-capture" className={SECTION_HEAD} style={SECTION_COLOR}>
            Capture
          </h3>
          <p className={SECTION_NOTE} style={SECTION_COLOR}>Opens the issue form with it attached.</p>
          <div className="grid grid-cols-3 gap-2">
            <PhotoButton large label="Photo" className={TILE} onCaptured={handleMedia} />
            <PhotoButton large fromLibrary label="Upload" className={TILE} onCaptured={handleMedia} />
            <VoiceNoteButton large className={TILE} onCaptured={handleMedia} />
          </div>
        </section>

        <section aria-labelledby="add-log">
          <h3 id="add-log" className={SECTION_HEAD} style={SECTION_COLOR}>
            Log
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ChoiceRow
              icon={<IconClipboard width={20} height={20} />}
              title="Evidence request"
              note="A document to ask ACSA for"
              onClick={handleEvidence}
              testId="add-evidence"
            />
            <ChoiceRow
              icon={<IconActivity width={20} height={20} />}
              title="Issue"
              note="Raise a finding without a photo"
              onClick={handleIssue}
              testId="add-issue"
            />
          </div>
        </section>

        <section aria-labelledby="add-library">
          <h3 id="add-library" className={SECTION_HEAD} style={SECTION_COLOR}>
            Photo library
          </h3>
          <p className={SECTION_NOTE} style={SECTION_COLOR}>Just keep the photo. Nothing is raised, and it can become an issue later.</p>
          <div className="grid grid-cols-2 gap-2">
            <PhotoButton large label="Take photo" className={TILE_WIDE} onCaptured={handleKeep} />
            <PhotoButton large fromLibrary label="Upload" className={TILE_WIDE} onCaptured={handleKeep} />
          </div>
          {kept > 0 && (
            <p className="mt-2 text-[12px] font-semibold" style={{ color: "var(--good)" }} role="status">
              {kept} photo{kept > 1 ? "s" : ""} kept in the photo library
              {hasContext ? ` · ${[presetSystem, presetDiscipline].filter(Boolean).join(" · ")}` : ""}. Take another, or close.
            </p>
          )}
        </section>
      </div>
    </Sheet>
  );
}
