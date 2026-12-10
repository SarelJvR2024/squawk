/* HOW THE REPORT IDENTIFIES ITSELF (Sarel, 10 Dec 2026: "any changes you can do
   to make it more professional"). A report that goes to ACSA carries the
   programme's name, the airport, the discipline and the revision, never the
   name of the tool that drew it. The same strings are used by the browser's
   print margins and by the "Download PDF" file, so the two cannot drift. */

export const REPORT_PROGRAMME = "TPJV · ACSA Asset Assurance Audit";

/** The running header, pages 2 onward. */
export function reportRunningHead(p: { airportName: string; discipline: string; revision?: string }): string {
  return [REPORT_PROGRAMME, p.airportName, p.discipline, p.revision].filter((x) => !!x && String(x).trim()).join(" · ");
}

/** The build that drew the page, so a stale device is visible on the page itself
 *  (the Electrical report of 10 Dec 2026 was exported from a cached old build). */
export const BUILD_ID: string = (process.env.NEXT_PUBLIC_BUILD_ID || "dev").slice(0, 7);

/** Added to the footer after the status line. */
export const FOOTER_BUILD = ` \u00b7 Build ${BUILD_ID}`;

/** Which revision a download will carry: the one already issued for this exact
 *  content, else the next one. The cover must say the same as the file name. */
export function revisionFor(
  register: readonly { revision: number; status: string; snapshot: string }[],
  status: string,
  snapshot: string
): number {
  const same = register.find((r) => r.status === status && r.snapshot === snapshot);
  if (same) return same.revision;
  return register.reduce((m, r) => Math.max(m, r.revision), 0) + 1;
}

export const revisionText = (n: number) => `R${String(n).padStart(2, "0")}`;
