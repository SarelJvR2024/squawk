"use client";

import { useMemo, useState } from "react";
import { Btn, Pill } from "@/components/ui/primitives";
import { AttachmentStrip, PhotoButton, VoiceNoteButton, forgetMedia } from "@/components/Capture";
import DisciplineChips from "@/components/DisciplineChips";
import OutcomeControl from "@/components/OutcomeControl";
import { areasAt, disciplinesAt, systemsOf, useAdhoc, useEntityCode, useStore } from "@/lib/store";
import { checksAt } from "@/lib/register";
import { assist, adhocTranscriptContext, useAssistAvailable } from "@/lib/assist";
import { IconCheck, IconSearch, IconX } from "@/components/ui/icons";
import type { AdHocItem, Attachment, Compliance } from "@/lib/types";

const uid = () => Math.random().toString(36).slice(2, 10);

/** ADD SOMETHING THE REGISTER DOES NOT COVER.
 *
 *  The auditor is walking. The budget is about ten seconds: type what you saw,
 *  take the photograph, keep moving. Everything else can be filled in over
 *  coffee, and the sheet reopens on the item to make that easy.
 *
 *  So exactly ONE field is required, and it is the description. Discipline,
 *  asset system, location, outcome and notes are all optional and all default
 *  to empty rather than to a guess:
 *
 *  · An unattributed observation is a real state. Forcing a discipline on it
 *    would put a guess into a client deliverable, and the guess would be
 *    indistinguishable from a judgement.
 *  · Half of what is worth recording on a walk is not about an asset system on
 *    our list. That is itself the finding.
 *
 *  The discipline and location DO pre-fill from whatever the list is filtered
 *  to, because an auditor filtered to Electrical on the apron is almost
 *  certainly recording something electrical on the apron — but a pre-fill is
 *  editable and a requirement is not, and that is the whole difference. */

export default function AddItemSheet({
  open,
  onClose,
  editing,
  /** What the list is filtered to right now, if anything. */
  presetDiscipline,
  presetArea,
  /** Set together with presetDiscipline by a caller that already knows which
   *  asset system this is for (the Capture workspace's own tree, tapping "+"
   *  on an asset-system row) — the existing chip search still lets the
   *  auditor change it, same as presetDiscipline always could. */
  presetSystem,
  /** Set by a caller that already knows which of the three the auditor meant
   *  (the Capture workspace's own Add menu asks Observation/Non-compliance
   *  up front) so OutcomeControl opens on that answer rather than unset —
   *  still just a starting value, still freely changed inside the sheet. */
  presetOutcome,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** The item being completed, or null when this is a new one. */
  editing: AdHocItem | null;
  presetDiscipline?: string | null;
  presetArea?: string | null;
  presetSystem?: string | null;
  presetOutcome?: Compliance | null;
  onSaved?: (id: string, message: string) => void;
}) {
  const entityCode = useEntityCode();
  const auditor = useStore((s) => s.auditor);
  const addAdhoc = useStore((s) => s.addAdhoc);
  const updateAdhoc = useStore((s) => s.updateAdhoc);
  const addAdhocAttachment = useStore((s) => s.addAdhocAttachment);
  const removeAdhocAttachment = useStore((s) => s.removeAdhocAttachment);
  const adhocItems = useAdhoc();
  const aiOn = useAssistAvailable();

  const disciplines = useMemo(() => disciplinesAt(entityCode), [entityCode]);
  const areas = useMemo(() => areasAt(entityCode), [entityCode]);

  /* Sarel: a new item should be able to take a photograph and a voice note
     the same sitting it is typed in, not only after reopening it from the
     list — "take the photograph, keep moving" was always the brief, and
     "this is where I need the microphone and add photos" pointed straight
     at the box above, BEFORE anything is typed. A photograph's reference
     (WALK-xxxxx_P01) is built from the item's own id, which does not exist
     until Record it is pressed — so a capture taken before that is held
     here, unattached, and only becomes part of the item (and gets its
     reference number) once there is an id for it to belong to. See
     pendingAttachments below. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const createdItem = createdId ? adhocItems.find((a) => a.id === createdId) ?? null : null;

  /* Photographs and a voice note taken BEFORE Record it is pressed — see the
     note above. Forgotten (blob and all) if the sheet closes without ever
     becoming a real item, same as any other capture nobody kept; folded
     into the new item, in the order they were taken, the moment it exists. */
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);

  /* A new item's draft. An item being completed writes straight through to the
     store on every change — it already exists, so there is nothing to lose and
     no Save to forget to press. */
  const [draft, setDraft] = useState<{
    description: string;
    discipline: string | null;
    system: string | null;
    area: string;
    outcome: Compliance | null;
    note: string;
  }>({
    description: "",
    discipline: presetDiscipline ?? null,
    system: presetSystem ?? null,
    area: presetArea ?? "",
    outcome: presetOutcome ?? null,
    note: "",
  });
  const [systemQuery, setSystemQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  /* ASSET SYSTEM AND NOTES START COLLAPSED — Sarel, on mobile: "there's
     still a lot of text... not minimized... I need to scroll." Both are
     explicitly optional (see this file's own header comment) and both used
     to render their full UI — a search box, a scrollable 40-chip list, a
     caveat sentence, or a whole second textarea — on every single open,
     whether or not the auditor ever touches them. Each now opens on a tap,
     same one field away, or stays open from the start if the item already
     carries a value, so editing an existing item never hides something it
     already has. */
  const [assetOpen, setAssetOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  const item = editing ?? createdItem;
  const value = item
    ? {
        description: item.description,
        discipline: item.discipline,
        system: item.system,
        area: item.area,
        outcome: item.outcome,
        note: item.note,
      }
    : draft;

  const set = (p: Partial<typeof draft>) => {
    setError(null);
    if (item) updateAdhoc(item.id, p);
    else setDraft((d) => ({ ...d, ...p }));
  };

  /* The 75 asset systems, scoped to the discipline once one is chosen and
     searched otherwise. Searchable rather than a 75-long select, because a
     select that long is unusable one-handed. */
  const systems = useMemo(() => {
    const all = value.discipline
      ? systemsOf(entityCode, value.discipline)
      : Array.from(new Set(checksAt(entityCode).map((c) => c.system)));
    const q = systemQuery.trim().toLowerCase();
    const list = q ? all.filter((s) => s.toLowerCase().includes(q)) : all;
    return list.slice(0, 40);
  }, [entityCode, value.discipline, systemQuery]);

  if (!open) return null;

  /* Every path that closes the sheet goes through here, so a stale
     just-created id can never bleed into the next time it opens fresh —
     without this, tapping "+ New item" again would reopen on the ITEM a
     minute ago created, not a blank draft, because this component instance
     is not remounted between opens. */
  const close = () => {
    setCreatedId(null);
    /* Never assigned to an item, so never recorded anywhere else — the
       bytes go the same way a discarded field-tray capture always has. */
    for (const a of pendingAttachments) void forgetMedia(a.blobKey);
    setPendingAttachments([]);
    setDraft({
      description: "",
      discipline: presetDiscipline ?? null,
      system: presetSystem ?? null,
      area: presetArea ?? "",
      outcome: presetOutcome ?? null,
      note: "",
    });
    onClose();
  };

  const save = () => {
    const text = value.description.trim();
    if (!text) {
      setError("Say what you found. Everything else can wait.");
      return;
    }
    if (item) return;
    const id = addAdhoc({
      origin: "field",
      description: text,
      discipline: draft.discipline,
      system: draft.system,
      area: draft.area.trim(),
      outcome: draft.outcome,
      note: draft.note.trim(),
      attachments: [],
      findingId: null,
      createdBy: auditor,
    });
    /* Whatever was taken before this id existed joins the item now, in the
       order it was captured — addAdhocAttachment assigns each photograph's
       reference number (P01, P02, …) off the item's attachments as they
       land, so calling it in order is what keeps that numbering true. */
    for (const { id: _pid, createdAt: _pc, ...rest } of pendingAttachments) {
      void _pid; void _pc;
      addAdhocAttachment(id, rest);
    }
    setPendingAttachments([]);
    /* NC raises its own finding automatically now, inside addAdhoc itself
       (store.ts) — guaranteed for every caller, not just this sheet, see
       that action's own comment. Read back whether it happened rather than
       deciding here: calling raiseFindingFrom a second time on top of the
       store's own would mint two findings for one observation. */
    const saved = useStore.getState().visitData().adhoc?.find((x) => x.id === id);
    onSaved?.(
      saved?.findingId ?? id,
      saved?.findingId
        ? `${id} recorded — not one of the 324 — ${saved.findingId} raised automatically`
        : `${id} recorded — not one of the 324`
    );
    /* Stay open, on the SAME id — see createdId's own note. */
    setCreatedId(id);
  };

  /* An observation becomes a finding when somebody decides it is one, OR the
     moment it is marked Non-Compliant. The NC path is automatic now, and
     guaranteed from one place regardless of which screen sets it — see
     store.ts's addAdhoc/updateAdhoc and raiseFindingFromAdhoc (Sarel: "if an
     item is marked Non Compliant... it should be added as an additional
     item which is non compliant automatically"). This button is the OTHER
     way a finding gets raised: a deliberate human decision on an
     observation that is not, or not yet, marked NC — plenty of what is
     worth recording on a walk is context, and a register that raises a
     finding for every observation is a register nobody can work through, so
     nothing here is automatic. Both paths build the exact same shape,
     because both call the store's own raiseFindingFromAdhoc rather than
     keeping a second copy of it here to drift from the first. */
  const raiseFinding = () => {
    if (!item || item.findingId) return;
    const id = useStore.getState().raiseFindingFromAdhoc(item);
    updateAdhoc(item.id, { findingId: id });
    onSaved?.(id, `${id} raised from ${item.id}`);
  };

  const label = "font-display text-[11px] font-semibold";
  const box =
    "mt-1 w-full rounded-[11px] border px-3 py-2.5 text-[13px] outline-none";
  const boxStyle = { background: "var(--panel)", borderColor: "var(--line-2)" };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-start sm:pt-[8vh]"
      style={{ background: "rgba(16,10,32,.5)", backdropFilter: "blur(4px)" }}
      onClick={close}
    >
      <div
        className="flex max-h-[92vh] w-full flex-col rounded-t-[16px] border sm:max-h-[84vh] sm:w-[min(600px,94vw)] sm:rounded-[16px]"
        style={{
          background: "var(--panel)",
          borderColor: "var(--line-2)",
          boxShadow: "var(--e3)",
          /* The sheet's own bottom clears the home indicator. Without this the
             Save button sits under the gesture bar on an iPhone and cannot be
             pressed at all. */
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3"
          style={{ borderColor: "var(--line)" }}
        >
          <div>
            <h3 className="flex items-center gap-1.5 text-[14px] font-bold">
              {item ? item.id : "Add an inspection item"}
              {/* A provenance mark, not a status — item 4 of Sarel's second
                  visual-hierarchy pass takes the brand accent off it. */}
              {item?.importKey && <Pill>IMPORTED, TPJV-PROPOSED</Pill>}
            </h3>
            {/* DESKTOP/TABLET ONLY — field-capture mobile pass, same reason
               as CheckDetail.tsx's own attribution line and this file's
               subtitle in field/page.tsx: a line between opening the sheet
               and reaching the camera on a screen for standing in front of
               the thing. */}
            <p
              className="mt-[2px] hidden text-[11px] sm:block"
              style={{ color: "var(--ink-3)" }}
            >
              Something on site the 324 check-points do not cover. It is recorded as
              ours, kept out of the completion count, and marked as such in every export.
            </p>
          </div>
          <button
            onClick={close}
            aria-label="Close"
            className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[8px]"
            style={{ color: "var(--ink-3)" }}
          >
            <IconX width={16} height={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label className="block">
            <span className={label}>What you found</span>
            <textarea
              autoFocus
              value={value.description}
              onChange={(e) => set({ description: e.target.value })}
              placeholder="Describe what you saw…"
              className={`${box} min-h-[86px] resize-y`}
              style={boxStyle}
            />
          </label>
          {error && (
            <div className="mt-1.5 text-[11.5px]" style={{ color: "var(--warn)" }}>
              {error}
            </div>
          )}

          {/* WP5's layout, applied here from the start: the text has the full
              width and the capture buttons sit under it, rather than sharing
              its horizontal run and squeezing it to a strip.

              AVAILABLE BEFORE Record it IS EVER PRESSED. A capture here, before
              the item exists, is held in pendingAttachments rather than
              dropped on the floor or forced to wait — see that state's own
              note. Once the item exists the same two buttons write straight
              to it, same as any other field on this sheet. */}
          {(() => {
            const attachments = item ? item.attachments : pendingAttachments;
            return (
              <>
                {/* LABELLED, NOT ICON-ONLY — field-capture mobile pass. Same
                   two buttons, same position (WP5's own layout, unchanged:
                   full-width text, capture buttons below it), just no
                   longer `compact` — "Photo"/"Voice note" read as the
                   prominent, obvious next step they are meant to be,
                   matching RaiseFindingSheet's own identical buttons. */}
                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <PhotoButton
                    onCaptured={(m) => {
                      const a = {
                        ...m,
                        /* WHERE IT WAS TAKEN, WITHOUT AN EXTRA TAP. The camera is
                           always where the auditor is, so it inherits the item's
                           own location; editable per photograph afterwards. */
                        location: value.area.trim(),
                        createdBy: auditor,
                      };
                      if (item) addAdhocAttachment(item.id, a);
                      else setPendingAttachments((cur) => [...cur, { ...a, id: uid(), createdAt: Date.now() }]);
                    }}
                  />
                  <PhotoButton
                    fromLibrary
                    label="Upload"
                    onCaptured={(m) => {
                      const a = {
                        ...m,
                        /* WHERE IT WAS TAKEN, WITHOUT AN EXTRA TAP. The camera is
                           always where the auditor is, so it inherits the item's
                           own location; editable per photograph afterwards. */
                        location: value.area.trim(),
                        createdBy: auditor,
                      };
                      if (item) addAdhocAttachment(item.id, a);
                      else setPendingAttachments((cur) => [...cur, { ...a, id: uid(), createdAt: Date.now() }]);
                    }}
                  />
                  <VoiceNoteButton
                    onCaptured={(m) => {
                      const a = { ...m, createdBy: auditor };
                      if (item) addAdhocAttachment(item.id, a);
                      else setPendingAttachments((cur) => [...cur, { ...a, id: uid(), createdAt: Date.now() }]);
                    }}
                  />
                </div>
                {attachments.length > 0 && (
                  <div className="mt-2">
                    <AttachmentStrip
                      attachments={attachments}
                      thumbSize={40}
                      onRemove={(id) => {
                        if (item) {
                          removeAdhocAttachment(item.id, id);
                        } else {
                          const a = pendingAttachments.find((x) => x.id === id);
                          if (a) void forgetMedia(a.blobKey);
                          setPendingAttachments((cur) => cur.filter((x) => x.id !== id));
                        }
                      }}
                      onUpdate={(id, p) => {
                        if (item) {
                          updateAdhoc(item.id, {
                            attachments: item.attachments.map((a) =>
                              a.id === id ? { ...a, ...p } : a
                            ),
                          });
                        } else {
                          setPendingAttachments((cur) =>
                            cur.map((a) => (a.id === id ? { ...a, ...p } : a))
                          );
                        }
                      }}
                      /* The write-up goes into Description, appended — the
                         same field a typed observation already fills, so a
                         transcribed voice note and typed text end up read
                         together rather than split across two boxes nobody
                         thinks to check both of. Works before the item exists
                         too — adhocTranscriptContext only ever reads the four
                         fields draft and item both carry. */
                      writeUp={
                        aiOn
                          ? (t) => assist("transcript", adhocTranscriptContext(t, item ?? draft))
                          : undefined
                      }
                      onAccept={(text) =>
                        set({
                          description: value.description.trim()
                            ? `${value.description}\n${text}`
                            : text,
                        })
                      }
                    />
                  </div>
                )}
              </>
            );
          })()}

          <div className="mt-4">
            <span className={label}>Outcome</span>
            <div className="mt-1.5">
              <OutcomeControl
                value={value.outcome}
                onChange={(o) => {
                  set({ outcome: o });
                  /* NC raises its own finding automatically now, inside
                     updateAdhoc itself (store.ts) — see that action's own
                     comment. `set` above already called it; read back
                     whether it actually raised one rather than deciding
                     here, so this never mints a second finding on top of
                     the store's own. Only for an item that already exists —
                     a brand new one takes save()'s own read-back path
                     instead, once there is an id for the store to have
                     raised against. */
                  if ((o === "NC" || o === "OBS") && item) {
                    const saved = useStore.getState().visitData().adhoc?.find((x) => x.id === item.id);
                    if (saved?.findingId) {
                      onSaved?.(
                        saved.findingId,
                        `${saved.findingId} raised automatically — marked ${o === "NC" ? "Non-Compliant" : "Observation"}`
                      );
                    }
                  }
                }}
                size={52}
                idPrefix="adhoc-outcome"
              />
            </div>
            <p className="mt-1.5 text-[15px]" style={{ color: "var(--ink-4)" }}>
              Usually Fail. Not forced — leaving it blank means not yet decided, which is
              a real answer on a walk.
            </p>
          </div>

          <label className="mt-4 block">
            <span className={label}>Where</span>
            <input
              value={value.area}
              onChange={(e) => set({ area: e.target.value })}
              list="adhoc-areas"
              placeholder="In your own words — Stand 12, north switch room…"
              className={box}
              style={boxStyle}
            />
            <datalist id="adhoc-areas">
              {areas.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            {/* THE SAME CAVEAT THE LIST CARRIES, and it belongs here more than
                anywhere: the suggestions in that list are the register's
                categories, and half of them are not places. */}
            <span className="mt-1 block text-[10.5px]" style={{ color: "var(--ink-4)" }}>
              Free text. The suggestions are the register&rsquo;s categories, not physical
              zones — real zone names have not been supplied yet.
            </span>
          </label>

          <div className="mt-4">
            <span className={label}>Discipline · optional</span>
            <div className="mt-1.5">
              <DisciplineChips
                value={value.discipline}
                onChange={(d) => set({ discipline: d, system: null })}
                options={disciplines}
                clearLabel="Not attributed"
              />
            </div>
          </div>

          <div className="mt-4">
            <span className={label}>Asset system · optional</span>
            {value.system ? (
              <div
                className="mt-1 flex items-center justify-between gap-2 rounded-[11px] border px-3 py-2.5"
                style={boxStyle}
              >
                <span className="text-[13px] font-semibold">{value.system}</span>
                <button
                  onClick={() => set({ system: null })}
                  aria-label="Clear asset system"
                  className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px]"
                  style={{ color: "var(--ink-3)" }}
                >
                  <IconX width={14} height={14} />
                </button>
              </div>
            ) : assetOpen ? (
              <>
                <div
                  className="mt-1 flex items-center gap-2 rounded-[11px] border px-3"
                  style={boxStyle}
                >
                  <IconSearch width={14} height={14} style={{ color: "var(--ink-3)" }} />
                  <input
                    autoFocus
                    value={systemQuery}
                    onChange={(e) => setSystemQuery(e.target.value)}
                    placeholder="Search the register's asset systems…"
                    aria-label="Search asset systems"
                    className="min-h-[44px] w-full border-none bg-transparent text-[13px] outline-none"
                  />
                </div>
                <div className="no-scrollbar mt-1.5 flex max-h-[132px] flex-wrap gap-[5px] overflow-y-auto">
                  {systems.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        set({ system: s });
                        setSystemQuery("");
                      }}
                      className="rounded-full border px-[11px] py-[7px] text-[11px]"
                      style={{
                        background: "var(--panel)",
                        borderColor: "var(--line)",
                        color: "var(--ink-2)",
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <span className="mt-1 block text-[10.5px]" style={{ color: "var(--ink-4)" }}>
                  Leave it blank if none of them fits. Something on site that belongs to no
                  asset system on our list is worth knowing about.
                </span>
              </>
            ) : (
              <button
                onClick={() => setAssetOpen(true)}
                className={`${box} text-left`}
                style={{ ...boxStyle, color: "var(--ink-3)" }}
              >
                <IconSearch width={13} height={13} style={{ display: "inline", marginRight: 6 }} />
                Search the register&rsquo;s asset systems…
              </button>
            )}
          </div>

          {noteOpen || value.note ? (
            <label className="mt-4 block">
              <span className={label}>Notes · optional</span>
              <textarea
                autoFocus={noteOpen && !value.note}
                value={value.note}
                onChange={(e) => set({ note: e.target.value })}
                placeholder="Anything else worth recording…"
                className={`${box} min-h-[64px] resize-y`}
                style={boxStyle}
              />
            </label>
          ) : (
            <button
              onClick={() => setNoteOpen(true)}
              className="mt-4 text-[11px] font-semibold"
              style={{ color: "var(--ink-3)" }}
            >
              + Add a note · optional
            </button>
          )}

          {item && (
            <div
              className="mt-4 rounded-[11px] border p-3"
              style={{ background: "var(--sunken)", borderColor: "var(--line)" }}
            >
              {item.findingId ? (
                <div className="text-[11.5px]" style={{ color: "var(--ink-2)" }}>
                  Raised as finding <b>{item.findingId}</b>. It is on the findings register
                  and rates like any other.
                </div>
              ) : (
                <>
                  <div className="text-[11.5px]" style={{ color: "var(--ink-2)" }}>
                    Is this a finding? Raising one carries this description across and links
                    the two, so it stays one thing rather than two accounts of it.
                  </div>
                  {!item.discipline && (
                    <div className="mt-1.5 text-[11px]" style={{ color: "var(--warn)" }}>
                      No discipline attributed. If this is here because something on site is
                      missing from the register, that is a finding against Asset Information
                      Management — worth considering, not imposed.
                    </div>
                  )}
                  <Btn className="mt-2.5" onClick={raiseFinding}>
                    Raise a finding from this
                  </Btn>
                </>
              )}
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: "var(--line)" }}
        >
          <Btn variant="ghost" onClick={close}>
            {item ? "Done" : "Cancel"}
          </Btn>
          {!item && (
            <Btn variant="primary" onClick={save} style={{ minHeight: 44 }}>
              <IconCheck width={14} height={14} />
              Record it
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}
