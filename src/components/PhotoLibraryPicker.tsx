"use client";

/** CHOOSE PHOTOGRAPHS FROM THE PHOTO LIBRARY.
 *
 *  Opened from Raise a finding ("From photo library") so a photograph taken
 *  earlier, with no finding behind it, can become the evidence for one now.
 *  Shows the library for this audit's site, the finding's own discipline and
 *  system first (see suggestFor), unused before used, newest first. Everything
 *  else is still one tap away behind "All photos". Picking is multi-select;
 *  nothing is attached until "Attach" is pressed, and nothing here moves or
 *  deletes a photograph — the library keeps its copy. */

import { useMemo, useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { Btn, Pill } from "@/components/ui/primitives";
import { PhotoThumb } from "@/components/Capture";
import { useEntityCode, useStore } from "@/lib/store";
import { libraryFor, suggestFor, usedBy } from "@/lib/photoLibrary";
import type { LibraryPhoto } from "@/lib/types";

export default function PhotoLibraryPicker({
  open,
  onClose,
  onPick,
  discipline,
  system,
  alreadyPicked = [],
}: {
  open: boolean;
  onClose: () => void;
  onPick: (photos: LibraryPhoto[]) => void;
  /** The finding's own discipline and system, if known — photographs that match
   *  are listed first. */
  discipline: string;
  system: string | null;
  /** Library photo ids already on the finding; shown ticked and not pickable twice. */
  alreadyPicked?: string[];
}) {
  const entityCode = useEntityCode();
  const library = useStore((s) => s.photoLibrary);
  const findings = useStore((s) => s.findings);
  const [all, setAll] = useState(false);
  const [sel, setSel] = useState<string[]>([]);

  const mine = useMemo(() => libraryFor(library, entityCode), [library, entityCode]);
  const ordered = useMemo(() => suggestFor(mine, findings, discipline, system), [mine, findings, discipline, system]);
  const matching = ordered.filter((p) => (!discipline || p.discipline === discipline) && (!system || p.system === system));
  const shown = all || matching.length === 0 ? ordered : matching;

  const toggle = (id: string) => setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const close = () => {
    setSel([]);
    setAll(false);
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Photo library"
      subtitle={mine.length === 0 ? "Nothing in the library yet" : `${mine.length} photo${mine.length > 1 ? "s" : ""} kept for this site`}
      wide
      footer={
        <>
          <Btn variant="ghost" onClick={close}>
            Cancel
          </Btn>
          <Btn
            variant="primary"
            disabled={sel.length === 0}
            onClick={() => {
              onPick(ordered.filter((p) => sel.includes(p.id)));
              close();
            }}
            style={{ minHeight: 44 }}
          >
            {sel.length > 0 ? `Attach ${sel.length} photo${sel.length > 1 ? "s" : ""}` : "Attach"}
          </Btn>
        </>
      }
    >
      {mine.length === 0 ? (
        <p className="text-[12.5px]" style={{ color: "var(--ink-3)" }}>
          No photographs in the library yet. Take one from the + button on any check, or from More → Photo library, and it
          will be here to attach later.
        </p>
      ) : (
        <>
          {(discipline || system) && matching.length > 0 && (
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px]" style={{ color: "var(--ink-3)" }}>
              <span>
                {all ? "All photos" : `Matching ${[discipline, system].filter(Boolean).join(" · ")}`}
              </span>
              <button type="button" onClick={() => setAll((v) => !v)} className="underline" style={{ color: "var(--acc)" }}>
                {all ? "Show matching only" : "Show all photos"}
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {shown.map((p) => {
              const have = alreadyPicked.includes(p.id);
              const on = sel.includes(p.id) || have;
              const used = usedBy(p.id, findings);
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={have}
                  onClick={() => toggle(p.id)}
                  aria-pressed={on}
                  aria-label={`${on ? "Deselect" : "Select"} photo ${p.attachment.caption || p.id}`}
                  className="flex flex-col gap-1 rounded-[11px] border p-1.5 text-left disabled:opacity-60"
                  style={{
                    borderColor: on ? "var(--acc)" : "var(--line-2)",
                    background: on ? "var(--acc-soft)" : "var(--panel)",
                  }}
                >
                  <span className="relative block">
                    <PhotoThumb a={p.attachment} size={110} />
                    {on && (
                      <span
                        className="absolute top-1 right-1 flex h-[20px] w-[20px] items-center justify-center rounded-full text-[12px] font-bold"
                        style={{ background: "var(--acc)", color: "var(--on-acc)" }}
                        aria-hidden
                      >
                        ✓
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 text-[11.5px] leading-[1.3] font-semibold">
                    {p.attachment.caption?.trim() || "No caption"}
                  </span>
                  <span className="flex flex-wrap gap-1 text-[10px]" style={{ color: "var(--ink-3)" }}>
                    {[p.discipline || "No discipline", p.system].filter(Boolean).join(" · ")}
                  </span>
                  {used.length > 0 && <Pill tone="warn">Used in {used.length} finding{used.length > 1 ? "s" : ""}</Pill>}
                </button>
              );
            })}
          </div>
        </>
      )}
    </Sheet>
  );
}
