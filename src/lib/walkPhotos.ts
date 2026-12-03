import type { AdHocItem, Attachment, Finding, Response } from "./types";

/** THE PHOTOGRAPHS BEHIND A FINDING (Sarel, 3 Dec 2026: "no photos in Triage for
 *  ORTIA" and "the report for Civil also has no photos").
 *
 *  A finding raised from a walk item does not carry that item's photographs;
 *  the item does, and the finding points back at it (AdHocItem.findingId, or
 *  Finding.fromItemId from an import pack). FindingDetail already follows that
 *  link, but the Triage table and the report only read the finding's own list,
 *  so ORTIA's 302 walk photographs never showed. A check's own inspection
 *  photographs live on its response in the same way.
 *
 *  This returns each finding with those photographs added to the END of its own
 *  list, de-duplicated by id. It is a read-only view for display: nothing is
 *  written back, so the finding itself, and what syncs, are unchanged. Returns
 *  the very same array when nothing was added. */
export function withLinkedPhotos(
  findings: Finding[],
  adhoc: AdHocItem[],
  responses: Record<string, Response> | undefined,
  visitId: string | null,
): Finding[] {
  const byFinding = new Map<string, AdHocItem[]>();
  const byItem = new Map<string, AdHocItem>();
  for (const a of adhoc) {
    byItem.set(a.id, a);
    if (a.findingId) byFinding.set(a.findingId, [...(byFinding.get(a.findingId) ?? []), a]);
  }
  let changed = false;
  const out = findings.map((f) => {
    const have = new Set((f.attachments ?? []).map((a) => a.id));
    const extra: Attachment[] = [];
    const take = (list: Attachment[] | undefined) => {
      for (const a of list ?? []) {
        if (a.kind !== "photo" || have.has(a.id)) continue;
        have.add(a.id);
        extra.push(a);
      }
    };
    for (const a of byFinding.get(f.id) ?? []) take(a.attachments);
    const from = f.fromItemId ? byItem.get(f.fromItemId) : undefined;
    if (from) take(from.attachments);
    if (f.checkId && responses && (!visitId || f.originVisit === visitId)) take(responses[f.checkId]?.attachments);
    if (extra.length === 0) return f;
    changed = true;
    return { ...f, attachments: [...(f.attachments ?? []), ...extra] };
  });
  return changed ? out : findings;
}
