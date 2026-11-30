"use client";

/** PHOTO LIBRARY — photographs kept for later.
 *
 *  Sarel, 28 Nov 2026: "there might be instances where you just want to take a
 *  photo, but it's not necessarily non-compliance. But you just want to take
 *  the photo and later on decide if you want to actually upload it as a
 *  non-compliance observation... still link it to a discipline and to an asset
 *  system, but it's just part of the photo library... and then we can improve
 *  the raise a finding... where we can either take a photo from there, upload a
 *  photo, or select from the app library."
 *
 *  This screen is the library itself: take or upload a photograph (tagged with a
 *  discipline and system as you go, or later), see everything kept for this
 *  site, edit the caption, place, discipline and system, raise a finding from a
 *  photograph, or hide one. Raise a finding's own "From photo library" button
 *  is the other way in. Nothing here is a finding; nothing leaves the device
 *  until a photograph is attached to one. */

import { useMemo, useState } from "react";
import { useEntityCode, useStore, disciplinesAt, systemsOf, checksAt } from "@/lib/store";
import { PhotoButton, PhotoThumb } from "@/components/Capture";
import { PhotoLightbox } from "@/components/PhotoLightbox";
import RaiseFindingSheet, { carryLibraryPhotosToRaiseForm } from "@/components/RaiseFindingSheet";
import { DisciplineSelect } from "@/components/ui/DisciplineSelect";
import { Btn, Empty, Panel, Pill } from "@/components/ui/primitives";
import { IconCamera } from "@/components/ui/icons";
import { UNSORTED, filterLibrary, libraryFor, usedBy } from "@/lib/photoLibrary";
import { useVisitId } from "@/lib/store";
import type { LibraryPhoto } from "@/lib/types";

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-ZA", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function PhotoLibraryPage() {
  const entityCode = useEntityCode();
  const visitId = useVisitId();
  const library = useStore((s) => s.photoLibrary);
  const findings = useStore((s) => s.findings);
  const addLibraryPhoto = useStore((s) => s.addLibraryPhoto);
  const updateLibraryPhoto = useStore((s) => s.updateLibraryPhoto);
  const removeLibraryPhoto = useStore((s) => s.removeLibraryPhoto);
  const restoreLibraryPhoto = useStore((s) => s.restoreLibraryPhoto);

  const disciplines = useMemo(() => disciplinesAt(entityCode), [entityCode]);
  /* What new photographs are tagged with as they are taken — chosen once, kept
     for the next shot, never required. */
  const [newDiscipline, setNewDiscipline] = useState("");
  const [newSystem, setNewSystem] = useState("");
  const [kept, setKept] = useState(0);

  const [fDiscipline, setFDiscipline] = useState("");
  const [fSystem, setFSystem] = useState("");
  const [fStatus, setFStatus] = useState<"all" | "unused" | "used">("all");
  const [query, setQuery] = useState("");
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [undo, setUndo] = useState<string | null>(null);

  const mine = useMemo(() => libraryFor(library, entityCode), [library, entityCode]);
  const shown = useMemo(
    () => filterLibrary(mine, { discipline: fDiscipline, system: fSystem, status: fStatus, query }, findings),
    [mine, fDiscipline, fSystem, fStatus, query, findings]
  );
  const unsorted = mine.filter((p) => !p.discipline).length;
  const allSystems = useMemo(() => Array.from(new Set(mine.map((p) => p.system).filter(Boolean))).sort(), [mine]);
  const newSystems = useMemo(() => (newDiscipline ? systemsOf(entityCode, newDiscipline) : []), [entityCode, newDiscipline]);
  const checksById = useMemo(() => new Map(checksAt(entityCode).map((c) => [c.id, c])), [entityCode]);

  const keep = (m: Parameters<typeof addLibraryPhoto>[0]) => {
    addLibraryPhoto(m, { discipline: newDiscipline, system: newSystem });
    setKept((n) => n + 1);
  };

  return (
    <div className="app-scroll flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 sm:px-6">
      <Panel>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <b className="font-display text-[13px]">Keep a photograph</b>
          <span className="text-[11px]" style={{ color: "var(--ink-3)" }}>
            Not a finding. It stays here until you decide.
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <DisciplineSelect
            ariaLabel="Discipline for new photographs"
            value={newDiscipline}
            onChange={(v) => {
              setNewDiscipline(v);
              setNewSystem("");
            }}
            options={[{ value: "", label: "Discipline — choose later" }, ...disciplines.map((d) => ({ value: d, label: d }))]}
          />
          <DisciplineSelect
            ariaLabel="Asset system for new photographs"
            value={newSystem}
            onChange={setNewSystem}
            options={[{ value: "", label: newDiscipline ? "Asset system — choose later" : "Pick a discipline first" }, ...newSystems.map((s) => ({ value: s, label: s }))]}
          />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-2.5">
          <PhotoButton large primary label="Take photo" onCaptured={keep} />
          <PhotoButton large fromLibrary label="Upload" onCaptured={keep} />
        </div>
        {kept > 0 && (
          <p className="mt-2 text-[12px] font-semibold" style={{ color: "var(--good)" }} role="status">
            {kept} photo{kept > 1 ? "s" : ""} kept. Add a caption below, or take another.
          </p>
        )}
      </Panel>

      <div className="flex flex-wrap items-center gap-2" data-testid="library-filters">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search captions, places, systems"
          aria-label="Search the photo library"
          className="min-w-[180px] flex-1 rounded-[11px] border px-3 py-[7px] text-[12px] outline-none"
          style={{ background: "var(--panel)", borderColor: "var(--line-2)" }}
        />
        <DisciplineSelect
          ariaLabel="Filter by discipline"
          value={fDiscipline}
          onChange={setFDiscipline}
          className="w-auto"
          options={[
            { value: "", label: "All disciplines" },
            ...(unsorted > 0 ? [{ value: UNSORTED, label: `Not yet sorted (${unsorted})` }] : []),
            ...disciplines.map((d) => ({ value: d, label: d })),
          ]}
        />
        <DisciplineSelect
          ariaLabel="Filter by asset system"
          value={fSystem}
          onChange={setFSystem}
          className="w-auto"
          options={[{ value: "", label: "All systems" }, ...allSystems.map((s) => ({ value: s, label: s }))]}
        />
        <DisciplineSelect
          ariaLabel="Filter by use"
          value={fStatus}
          onChange={(v) => setFStatus(v as "all" | "unused" | "used")}
          className="w-auto"
          options={[
            { value: "all", label: "All photos" },
            { value: "unused", label: "Not used in a finding" },
            { value: "used", label: "Used in a finding" },
          ]}
        />
        <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
          {shown.length} of {mine.length}
        </span>
      </div>

      {undo && (
        <div className="flex items-center justify-between gap-2 rounded-[11px] border px-3 py-2 text-[12px]" style={{ borderColor: "var(--line-2)", background: "var(--sunken)" }}>
          Photo hidden from the library.
          <Btn
            onClick={() => {
              restoreLibraryPhoto(undo);
              setUndo(null);
            }}
          >
            Undo
          </Btn>
        </div>
      )}

      {mine.length === 0 ? (
        <Empty>
          <IconCamera width={26} height={26} />
          <div>No photographs yet. Take one above, or use the + button on any check.</div>
        </Empty>
      ) : shown.length === 0 ? (
        <Empty>
          <div>No photographs match.</div>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p, i) => (
            <LibraryCard
              key={p.id}
              photo={p}
              usedIn={usedBy(p.id, findings)}
              checkLabel={p.checkId ? (checksById.get(p.checkId)?.id ?? p.checkId) : ""}
              systems={p.discipline ? systemsOf(entityCode, p.discipline) : Array.from(new Set(checksAt(entityCode).map((c) => c.system)))}
              disciplines={disciplines}
              onOpen={() => setLightbox(i)}
              onUpdate={(patch) => updateLibraryPhoto(p.id, patch)}
              onRaise={() => {
                carryLibraryPhotosToRaiseForm([p.id]);
                setRaiseOpen(true);
              }}
              onRemove={() => {
                removeLibraryPhoto(p.id);
                setUndo(p.id);
              }}
            />
          ))}
        </div>
      )}

      {lightbox !== null && shown[lightbox] && (
        <PhotoLightbox
          photos={shown.map((p) => ({
            attachment: p.attachment,
            system: p.system || "General",
            summary: p.attachment.caption || p.discipline || "Photograph",
            fallbackAt: p.createdAt,
          }))}
          index={lightbox}
          onIndex={setLightbox}
          onClose={() => setLightbox(null)}
          entityCode={entityCode}
          visitId={visitId}
        />
      )}

      <RaiseFindingSheet open={raiseOpen} onClose={() => setRaiseOpen(false)} onSaved={() => setRaiseOpen(false)} />
    </div>
  );
}

function LibraryCard({
  photo: p,
  usedIn,
  checkLabel,
  systems,
  disciplines,
  onOpen,
  onUpdate,
  onRaise,
  onRemove,
}: {
  photo: LibraryPhoto;
  usedIn: string[];
  checkLabel: string;
  systems: string[];
  disciplines: string[];
  onOpen: () => void;
  onUpdate: (patch: { discipline?: string; system?: string; caption?: string; location?: string }) => void;
  onRaise: () => void;
  onRemove: () => void;
}) {
  const box = "w-full rounded-[9px] border px-2.5 py-[6px] text-[12px] outline-none";
  const boxStyle = { background: "var(--panel)", borderColor: "var(--line-2)" };
  return (
    <div className="flex gap-3 rounded-[13px] border p-2.5" style={{ borderColor: "var(--line-2)", background: "var(--panel)" }} data-testid="library-card">
      <button type="button" onClick={onOpen} aria-label={`Open photo ${p.attachment.caption || p.id}`} className="shrink-0 self-start">
        <PhotoThumb a={p.attachment} size={104} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]" style={{ color: "var(--ink-3)" }}>
          <span className="font-mono">{p.id}</span>
          <span>·</span>
          <span>{when(p.attachment.takenAt ?? p.createdAt)}</span>
          {checkLabel && <Pill>{checkLabel}</Pill>}
          {usedIn.length > 0 ? <Pill tone="warn">Used in {usedIn.join(", ")}</Pill> : <Pill>In library</Pill>}
        </div>
        <input
          defaultValue={p.attachment.caption ?? ""}
          onBlur={(e) => e.target.value !== (p.attachment.caption ?? "") && onUpdate({ caption: e.target.value })}
          placeholder="What does it show?"
          aria-label="Caption"
          className={box}
          style={boxStyle}
        />
        <input
          defaultValue={p.attachment.location ?? ""}
          onBlur={(e) => e.target.value !== (p.attachment.location ?? "") && onUpdate({ location: e.target.value })}
          placeholder="Where was it taken?"
          aria-label="Place"
          className={box}
          style={boxStyle}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <DisciplineSelect
            ariaLabel="Discipline"
            value={p.discipline}
            onChange={(v) => onUpdate({ discipline: v, system: "" })}
            options={[{ value: "", label: "No discipline" }, ...disciplines.map((d) => ({ value: d, label: d }))]}
          />
          <DisciplineSelect
            ariaLabel="Asset system"
            value={p.system}
            onChange={(v) => onUpdate({ system: v })}
            options={[
              { value: "", label: "No asset system" },
              ...(p.system && !systems.includes(p.system) ? [{ value: p.system, label: p.system }] : []),
              ...systems.map((s) => ({ value: s, label: s })),
            ]}
          />
        </div>
        <div className="mt-0.5 flex flex-wrap gap-1.5">
          <Btn variant="primary" onClick={onRaise} className="min-h-[36px]! px-3! py-1! text-[11.5px]" data-testid="library-raise">
            Raise a finding
          </Btn>
          <Btn variant="ghost" onClick={onRemove} className="min-h-[36px]! px-3! py-1! text-[11.5px]">
            Remove
          </Btn>
        </div>
      </div>
    </div>
  );
}
