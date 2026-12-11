import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* REPORT POLISH, 10 Dec 2026: the identity a client sees, the revision on the cover
   matching the file, tables in reference order, no stray placeholders. */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const { reportRunningHead, revisionFor, revisionText, REPORT_PROGRAMME, FOOTER_BUILD } = await import("../src/lib/reportIdentity.ts");
const { scrubCodes } = await import("../src/lib/reportText.ts");
const report = src("components", "ReviewRiskReport.tsx");
const page = src("app", "report", "page.tsx");

check("the running header names the programme, airport, discipline and revision, never the tool", reportRunningHead({ airportName: "O.R. Tambo International Airport", discipline: "Civil", revision: "R03" }) === `${REPORT_PROGRAMME} · O.R. Tambo International Airport · Civil · R03` && !/Squawk/.test(REPORT_PROGRAMME));
check("a missing revision leaves no dangling separator", !/· $/.test(reportRunningHead({ airportName: "A", discipline: "B" })));
const reg = [{ revision: 1, status: "Interim", snapshot: "a" }, { revision: 3, status: "Interim", snapshot: "c" }];
check("the cover shows the revision already issued for identical content (the file and the cover agree)", revisionFor(reg, "Interim", "c") === 3);
check("new content is the next revision after the highest", revisionFor(reg, "Interim", "z") === 4 && revisionFor([], "Interim", "z") === 1);
check("revision text is R + two digits", revisionText(3) === "R03" && revisionText(12) === "R12");
check("the footer carries the build that drew the page", /Build /.test(FOOTER_BUILD) && /FOOTER_BUILD/.test(report) && /footerSuffix: FOOTER_BUILD/.test(page) && /NEXT_PUBLIC_BUILD_ID/.test(fs.readFileSync(path.join(here, "..", "next.config.ts"), "utf8")));
check("the PDF header and the cover use the same helper", /reportRunningHead\(/.test(page) && /reportRunningHead\(/.test(report) && !/Squawk Assurance/.test(page + report));
check("a stripped check code leaves no '(see )' behind", !/\(see\s*\)/.test(scrubCodes("Note: depends on the project (see F-0TBDV).")) && scrubCodes("Rest (see KSIA-CIV-014).") === "Rest.");
check("findings and evidence are listed in reference-number order", /\(a\.refNo \?\? Infinity\) - \(b\.refNo \?\? Infinity\)/.test(report) && (report.match(/refNo \?\? Infinity/g) ?? []).length >= 4);
check("a dash-typed list prints as a list", /function ListText/.test(report) && /<ListText text=/.test(report));
check("an empty 'evidence needed' says so instead of a bare dash", /Not yet specified/.test(report));
check("unassessed rows say so once above the table, not on every row", /data-testid="report-unassessed-note"/.test(report) && !/>Not yet assessed</.test(report));
check("page one carries a document-control line and a summary in words", /data-testid="report-doc-control"/.test(report) && /data-testid="report-summary"/.test(report) && !/Prepared by \{auditor/.test(report));
check("the breakdown headers are spelled out", /Non-compliant<\/th>/.test(report) && /Awaiting evidence<\/th>/.test(report) && /Total findings<\/th>/.test(report) && !/Non-compl\.</.test(report));
check("the same note under several photographs of one finding is written once", /sameAs/.test(report) && /same finding as Figure/.test(report));

/* SYNC STATUS, 10 Dec 2026: one dropped request is not "not syncing". */
const shared = src("lib", "shared.ts");
check("a single failed sync shows 'retrying', not the red error state", /FAILS_BEFORE_ERROR = 3/.test(shared) && /fails < FAILS_BEFORE_ERROR\s*\?\s*"retrying"/.test(shared));
check("a good sync clears the failure count and a wrong passphrase goes straight to error", /setFails\(refused \|\| pushIncomplete \? \(n\) => n \+ 1 : 0\)/.test(shared) && /setFails\(FAILS_BEFORE_ERROR\)/.test(shared));
check("a sync request has a deadline, so a hung one can no longer block every later tick", /SYNC_TIMEOUT_MS/.test(shared) && /AbortController/.test(shared));
check("a dropped or non-JSON answer is retried once before it counts as a failed sync", /RETRY_PAUSE_MS/.test(shared) && /"transient" in got/.test(shared));
check("the stored reason says what actually happened, not one catch-all sentence", /connection dropped/.test(shared) && /took too long/.test(shared) && /without data/.test(shared));
const { batchRows } = await import("../src/lib/syncWatermark.ts");
const big = (n, at) => Array.from({ length: n }, (_, i) => ({ kind: "finding", id: `f${at}-${i}`, updated_at: at, payload: "x".repeat(1000) }));
const rowsIn = [...big(3, 30), ...big(2, 10), ...big(2, 20)];
const bs = batchRows(rowsIn, 4000);
check("a large push is split into requests under the size limit, oldest first", bs.length > 1 && bs.every((b) => JSON.stringify(b).length < 6000) && bs.flat().length === rowsIn.length && bs.flat().every((r, i, a) => i === 0 || a[i - 1].updated_at <= r.updated_at));
check("a batch never ends inside a run of rows with the same timestamp", bs.every((b, i) => i === 0 || b[0].updated_at > bs[i - 1][bs[i - 1].length - 1].updated_at));
check("nothing to push still makes one request, and a small push is one batch", batchRows([], 4000).length === 0 && batchRows(big(2, 5), 4000).length === 1);
check("earlier batches are push-only and the watermark moves as each is confirmed", /pull: false/.test(shared) && /local\.set\(pushedKey\(entity, visit\), String\(pushedTo\)\)/.test(shared) && /body\.pull === false/.test(fs.readFileSync(path.join(here, "..", "src", "app", "api", "sync", "route.ts"), "utf8")));
const pdfsrc = fs.readFileSync(path.join(here, "..", "src", "lib", "reportPdf.ts"), "utf8");
const rr = src("components", "ReviewRiskReport.tsx");
check("annexure photographs that have a full-size image are flagged for the PDF; thumbnail-only ones are not", /thumbOnly \? \{\} : \{ "data-pdf-photo": "1" \}/.test(rr));
check("the PDF lays the original photograph over its place on the page", /img\[data-pdf-photo\]/.test(pdfsrc) && /pdf\.addImage\(data, "JPEG"/.test(pdfsrc));
check("a photograph cut by a page break is left as the page picture", /ph\.top < y0 - 1 \|\| ph\.top \+ ph\.h > y1 \+ 1/.test(pdfsrc));
const storeSrc = src("lib", "store.ts");
check("an audit's own label, dates and note are pushed with the audit", /add\("auditMeta", "meta", meta\.updatedAt, meta\)/.test(shared) && /"auditMeta"/.test(shared));
check("a pulled audit label is applied only if newer than this device's own edit", /have && have\.updatedAt >= meta\.updatedAt\) return false/.test(storeSrc) && /applyAuditMeta\(entity, visit,/.test(shared));
check("a pulled label keeps the sender's stamp, so it is not re-stamped and bounced back", /updatedAt: meta\.updatedAt,\s*\n\s*updatedBy: String\(meta\.updatedBy/.test(storeSrc));
const panel = src("components", "SharedPanel.tsx");
check("the panel says Reconnecting / Needs attention, never 'NOT SYNCING'", /Reconnecting/.test(panel) && /Needs attention/.test(panel) && !/Not syncing/.test(panel));

console.log(`\n${failures === 0 ? "REPORT POLISH OK" : `${failures} FAILURES`}`);
process.exit(failures ? 1 : 0);
