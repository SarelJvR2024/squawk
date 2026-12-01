/* A small per-tab memory for things an auditor is in the middle of — an open
   sheet, a half-typed request — so a re-render, a remount or a background sync
   cannot take them away (Sarel, 1 Dec 2026: "evidence request popup disappears
   and clears after a few seconds, make sure it doesn't happen"). sessionStorage
   lives for the tab only; every access is wrapped because it can throw (private
   windows, blocked site data) and the screen must work without it. */
export function readDraft(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(`squawk.draft.${key}`);
  } catch {
    return null;
  }
}
export function writeDraft(key: string, value: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (value) window.sessionStorage.setItem(`squawk.draft.${key}`, value);
    else window.sessionStorage.removeItem(`squawk.draft.${key}`);
  } catch {
    /* nothing to do: the draft simply is not kept */
  }
}
