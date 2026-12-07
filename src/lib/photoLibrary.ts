/** THE PHOTO LIBRARY — pure rules, no React, no store read.
 *
 *  A library photo is an image kept for later: taken at a place, tagged with a
 *  discipline and an asset system, and turned into a finding only if the
 *  auditor decides it is one. See LibraryPhoto in types.ts for the shape and
 *  the reasoning. Everything the screens need to decide lives here so it can
 *  be tested without a browser. */

import type { Finding, LibraryPhoto } from "./types";

/** Photos for one entity, newest first, hidden ones left out. */
export function libraryFor(photos: LibraryPhoto[], entity: string): LibraryPhoto[] {
  return photos
    .filter((p) => p.entity === entity && !p.deletedAt)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** The findings (not deleted) that hold this library photo, by id. Derived
 *  from the findings, so it cannot disagree with them. */
export function usedBy(photoId: string, findings: Finding[]): string[] {
  return findings
    .filter((f) => !f.deletedAt && (f.attachments ?? []).some((a) => a.fromLibraryId === photoId))
    .map((f) => f.id);
}

export interface LibraryFilter {
  discipline?: string; // "" or undefined = any; "__none" = not yet classified
  system?: string; // "" or undefined = any
  status?: "all" | "unused" | "used";
  query?: string;
}

export const UNSORTED = "__none";

export function filterLibrary(photos: LibraryPhoto[], f: LibraryFilter, findings: Finding[]): LibraryPhoto[] {
  const q = (f.query ?? "").trim().toLowerCase();
  return photos.filter((p) => {
    if (f.discipline === UNSORTED ? p.discipline !== "" : f.discipline && p.discipline !== f.discipline) return false;
    if (f.system && p.system !== f.system) return false;
    if (f.status === "unused" && usedBy(p.id, findings).length > 0) return false;
    if (f.status === "used" && usedBy(p.id, findings).length === 0) return false;
    if (q) {
      const hay = `${p.attachment.caption ?? ""} ${p.attachment.location ?? ""} ${p.system} ${p.discipline} ${p.attachment.assetName ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** What the picker in Raise a finding shows first: photos in the finding's own
 *  discipline (and system, when one is chosen), unused before used, newest
 *  first. The rest are still there behind "All photos". */
export function suggestFor(photos: LibraryPhoto[], findings: Finding[], discipline: string, system: string | null): LibraryPhoto[] {
  const score = (p: LibraryPhoto) =>
    (discipline && p.discipline === discipline ? 2 : 0) +
    (system && p.system === system ? 1 : 0) +
    (usedBy(p.id, findings).length === 0 ? 0.5 : 0);
  return [...photos].sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt);
}

/** Whether a stored file is still held by the library or by any record, so
 *  deleting one holder never frees a file another still points at. */
export function blobHeldElsewhere(
  blobKey: string | undefined,
  library: LibraryPhoto[],
  findings: Finding[],
  exceptAttachmentId?: string
): boolean {
  if (!blobKey) return false;
  if ((library ?? []).some((p) => p.attachment.blobKey === blobKey)) return true;
  return (findings ?? []).some((f) => (f.attachments ?? []).some((a) => a.blobKey === blobKey && a.id !== exceptAttachmentId));
}
