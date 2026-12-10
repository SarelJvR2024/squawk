/* THE PRINTABLE ROOT-CAUSE REPORT — Sarel: "Scope out and build for me
 * reports for all the information that we captured. Similar type of
 * information as what we have in the review root cause page that would
 * make it look professional. Take some guidance from the PDF reports I've
 * shared with you... generate a report based on the discipline that's
 * selected in the filters."
 *
 * Two new files: src/app/report/page.tsx (the route, outside the (app)
 * route group — no AppShell nav) and src/components/ReviewRiskReport.tsx
 * (the printable content), plus a "Generate report" trigger wired into
 * ReviewRiskTable.tsx's own discipline filter.
 *
 * Source-read, same bespoke-runner convention every other suite here uses —
 * see tests/review-table-v2.test.mjs's own header for why this is more
 * reliable than mounting React to print a page. */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");

const report = src("components", "ReviewRiskReport.tsx");
const reportPage = src("app", "report", "page.tsx");
const table = src("components", "ReviewRiskTable.tsx");
const panel = src("components", "ReviewRiskPanel.tsx");
const riskVocab = src("lib", "riskVocab.ts");
const globals = src("app", "globals.css");
const typesSrc = src("lib", "types.ts");
const storeSrc = src("lib", "store.ts");
const sharepointSrc = src("lib", "sharepoint.ts");
const exportsSrc = src("lib", "exports.ts");

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

/* ---- 1 · the route lives outside (app) on purpose ---------------------- */

check(
  "the report route is outside the (app) route group — no AppShell nav on a page meant to be printed",
  fs.existsSync(path.join(here, "..", "src", "app", "report", "page.tsx")) &&
    !fs.existsSync(path.join(here, "..", "src", "app", "(app)", "report"))
);
check(
  "it reads only ?discipline= from the URL — everything else comes off the same persisted store a new tab already shares",
  /searchParams\.get\("discipline"\)/.test(reportPage) &&
    !/searchParams\.get\("entity"\)/.test(reportPage) &&
    !/searchParams\.get\("visit"\)/.test(reportPage)
);
check(
  "useSearchParams is wrapped in Suspense, same pattern review/page.tsx and findings/page.tsx already use",
  /<Suspense/.test(reportPage) && /useSearchParams/.test(reportPage)
);
check(
  "it carries the same hydration gate AppShell gives every other screen — this page has no shell to borrow it from",
  /useStore\(\(s\) => s\.hydrated\)/.test(reportPage) && /if \(!hydrated\)/.test(reportPage)
);
check(
  "with no discipline in the URL it says so rather than rendering an empty report",
  /if \(!discipline\)/.test(reportPage)
);

/* ---- 2 · findings scoped by discipline, off the real hooks ------------- */

check(
  "findings come from useVisitFindings — the same scoped-by-entity-and-visit hook every other Review surface uses, not a second query",
  /useVisitFindings\(\)/.test(reportPage)
);
check(
  "the report further narrows to exactly the one discipline in the URL",
  /findings\.filter\(\(f\) => f\.discipline === discipline\)/.test(reportPage)
);

/* ---- 3 · the report content reuses real vocab/functions, no new copies - */

check(
  "the three-source Finding text (desk note, finding, evidence review) is in the SAME order the table's own Finding column uses",
  (() => {
    const start = report.indexOf("function findingParts(");
    const fn = start === -1 ? "" : report.slice(start, report.indexOf("\n}\n", start) + 2);
    return (
      fn.length > 0 &&
      fn.indexOf("r?.observation") < fn.indexOf("reportFindingText(") &&
      fn.indexOf("reportFindingText(") < fn.indexOf("r?.evidenceProves")
    );
  })()
);
check(
  "root cause / impact distributions use the SAME countByMultiSelect every other roll-up in this app uses — not a second counting function",
  /import \{ countByMultiSelect, findingTypeFor \} from "@\/lib\/reviewRisk"/.test(report) &&
    /countByMultiSelect\(findings, \(f\) => f\.rootCauseCategories\)/.test(report) &&
    /countByMultiSelect\(findings, \(f\) => f\.impactAreas\)/.test(report)
);
check(
  "the timeline distribution reads TIMELINES from riskVocab.ts, not a hand-typed list that could drift from the table's own",
  /import \{ ROOT_CAUSES, LEGACY_ROOT_CAUSES, IMPACT_AREAS, TIMELINES \} from "@\/lib\/riskVocab"/.test(report)
);
check(
  "TIMELINES is still exactly the three categories this report's distribution table assumes",
  /export const TIMELINES = \["Immediate", "Before next audit", "Long term"\];/.test(riskVocab)
);
check(
  "the non-compliance/observation split reads findingTypeFor — the same classification the table uses — and the Type column is gone (the section heading already says which it is)",
  /findingTypeFor\(f\) === "non-compliance"/.test(report) && !/<th[^>]*>Type<\/th>/.test(report)
);

/* ---- 4 · print output is deterministic, not theme- or viewport-dependent */

check(
  "colours are fixed hex, never this app's var(--acc)/var(--ink) theme variables — a report printed from a dark-mode session must not print dark",
  !/var\(--/.test(report)
);
check(
  "a page.pdf()/print run gets A4 pages with a repeating page-number footer via CSS Paged Media, not a hand-rolled page-break scheme",
  /@page \{/.test(report) &&
    /size: A4/.test(report) &&
    /counter\(page\)/.test(report) &&
    /counter\(pages\)/.test(report)
);
check(
  "the findings list is a plain HTML <table>, specifically so the browser repeats <thead> on every printed page with no custom pagination code",
  /thead \{ display: table-header-group !important; \}/.test(report)
);
check(
  "table rows and KPI cards are guarded against being split across a page break",
  /tr, \.report-card, \.metric-box, \.rr-card, figure \{ break-inside: avoid !important; page-break-inside: avoid !important; \}/.test(report) &&
    /tbody\.rr-unit \{ break-inside: avoid/.test(report) &&
    /rr-table tbody tr:last-child \{ break-before: avoid; \}/.test(report)
);
check(
  "the on-screen toolbar (Download PDF button) is hidden in print, so it never shows up on the PDF itself",
  /\.rr-report-toolbar, \.rr-noprint \{ display: none !important; \}/.test(report)
);

/* ---- 5 · the app's fixed-shell html/body rule is overridden for this
   route specifically, not edited globally — see globals.css's own note on
   why that rule exists app-wide. */

check(
  "globals.css still sets the app-wide fixed-shell html/body rule — untouched by this feature",
  /html,\s*\nbody \{\s*\n\s*height: 100%;\s*\n\s*overflow: hidden;/.test(globals)
);
check(
  "the report overrides that rule for its own route only (inside its own <style>, not in globals.css) — print pagination needs real overflow, which a 100%-height hidden body never gives it",
  /html, body \{ height: auto !important; overflow: visible !important; background: #FFFFFF !important; \}/.test(report)
);

/* ---- 6 · the trigger on the Review table ------------------------------- */

check(
  "ReviewRiskTable.tsx has a Generate report link, enabled only once a discipline is picked — not system/impact/root-cause, which narrow WITHIN a discipline rather than naming one",
  /fx\.discipline \? \(/.test(table) &&
    /href=\{`\/report\?discipline=\$\{encodeURIComponent\(fx\.discipline\)\}`\}/.test(table)
);
check(
  "it opens in a new tab, not router.push — the report is meant to be printed/saved and come back to, not navigated away to",
  (() => {
    const start = table.indexOf("Report for {fx.discipline}");
    const near = start === -1 ? "" : table.slice(Math.max(0, start - 400), start);
    return /target="_blank"/.test(near) && /rel="noopener noreferrer"/.test(near);
  })()
);
check(
  "with no discipline picked, the button is disabled with a tooltip explaining why — same convention EvidenceReviewView's own discipline-gated button uses",
  /title="Pick one discipline in the filter first"/.test(table)
);

/* ---- 7 · Finding.actionPlan — Sarel: "Add an option to add action and
   improvement plan for any row in the root cause table. This will be the
   action plan for the airports to improve the asset assurance." -------- */

check(
  "Finding.actionPlan exists, optional and free text, same shape as rootCauseNote",
  /actionPlan\?: string;/.test(typesSrc)
);
check(
  "the persist version bumped for it, with a no-op migration (purely additive, same reasoning as Finding.timeline's own v43 entry)",
  /version: 45,/.test(storeSrc) && /if \(from < 44\)/.test(storeSrc)
);
check(
  "the Action plan is edited in the drawer (Sarel, 27 Nov 2026: the table row is one line), no longer as a table column with its own popover cell",
  !/function ActionPlanCell/.test(table) && !/<Th>Action plan<\/Th>/.test(table) && /Action &amp; improvement plan/.test(panel)
);
check(
  "the drawer (ReviewRiskPanel) ALSO carries the field — RiskPatch includes actionPlan, and its own textarea binds directly",
  /\| "actionPlan"/.test(panel) &&
    /value={finding\.actionPlan \?\? ""}/.test(panel) &&
    /onChange={\(e\) => onChange\({ actionPlan: e\.target\.value }\)}/.test(panel)
);
check(
  "the action plan is kept distinct from the root-cause note everywhere — different labels, different fields, never aliased",
  /Action \&amp;? ?improvement plan|Action & improvement plan/.test(panel) &&
    !/rootCauseNote.*actionPlan|actionPlan.*rootCauseNote/.test(panel)
);

/* ---- 8 · the sync — Sarel: "add to the sync to SharePoint." Same
   findingRiskFieldsFor() aggregation shape as the other four Review
   risk-fields, on both the portal and the workbook, never just one. ---- */

check(
  "findingRiskFieldsFor returns actionPlan, aggregated the same join-distinct-non-empty way as rootCauseNote",
  (() => {
    const start = sharepointSrc.indexOf("export function findingRiskFieldsFor");
    const fn = start === -1 ? "" : sharepointSrc.slice(start, sharepointSrc.indexOf("\n}\n", start) + 2);
    return (
      fn.length > 0 &&
      /actionPlan: string \| null;/.test(fn) &&
      /actionPlans\.add\(plan\)/.test(fn) &&
      /actionPlan: actionPlans\.size \? \[\.\.\.actionPlans\]\.join\(" \| "\) : null/.test(fn)
    );
  })()
);
check(
  "findingActionPlan has real SharePoint column candidates and is in the FINDINGS contract, so the column actually gets asked for",
  /findingActionPlan: \[/.test(sharepointSrc) && /"findingActionPlan"/.test(sharepointSrc)
);
check(
  "the portal sync call site actually sends it, not just the aggregation function returning it unused",
  /findingActionPlan: riskFields\.actionPlan,/.test(sharepointSrc)
);
check(
  "the Excel workbook carries it on BOTH sheets (Findings sheet directly, Hazards sheet aggregated) — the sync-integrity review's own standing rule: never just the portal",
  /f\.actionPlan \?\? ""/.test(exportsSrc) &&
    /riskFields\.actionPlan \?\? ""/.test(exportsSrc) &&
    /header: "Action plan"/.test(exportsSrc) &&
    /header: "Action plan \(findings\)"/.test(exportsSrc)
);

/* ---- 9 · the report's second pass — Sarel, after seeing the first
   version: "have a section that lists the evidence that's requested,
   then list of specifically the quick wins or immediate action items,
   and then full list of all findings, information, photos... Add this
   to the report in a new category." ------------------------------------ */

check(
  "an Evidence requested section exists, scoped to this discipline via the SAME disciplineFor() the real Evidence tab uses — not a second scoping rule",
  /Evidence requested/.test(report) &&
    /import { EVIDENCE_COMPLIANCE_LABEL, TRACKING_LABEL, disciplineFor, trackingStage } from "@\/lib\/evidence"/.test(report) &&
    /disciplineFor\(e, checkDisciplineOf\) === discipline/.test(report)
);
check(
  "its status column reads the SAME trackingStage\\(\\)\\/TRACKING_LABEL the real Evidence tab reads, never a second status vocabulary",
  /TRACKING_LABEL\[trackingStage\(e\)\]/.test(report)
);
check(
  "the evidence table shows an Evidence feedback column (rating, analysis note, insufficient/unavailable reason, or 'Awaiting feedback') in place of Requested from",
  /<th[^>]*>Evidence feedback<\/th>/.test(report) &&
    !/<th[^>]*>Requested from<\/th>/.test(report) &&
    /function evidenceFeedback/.test(report) &&
    /EVIDENCE_COMPLIANCE_LABEL\[e\.complianceRating\]/.test(report) &&
    /Awaiting feedback/.test(report)
);
check(
  "a Quick wins / immediate action items section exists, pulling out Timeline === Immediate on its own rather than leaving it as one row of the distribution table",
  /Quick wins/.test(report) && /f\.timeline === "Immediate"/.test(report)
);
check(
  "it is visually distinguished (its own amber table variant), not styled identically to every other table on the page",
  /rr-amber/.test(report) && /\.rr-table\.rr-amber th/.test(report)
);
check(
  "the findings table's Photo cell is one small uncropped preview (thumbDataUrl, no async hook) naming every photograph ('Photos 3, 4'), pointing to the Photographic evidence section; no photo shows a dash, never the word None",
  (() => {
    const start = report.indexOf("function PhotoCell");
    const fn = start === -1 ? "" : report.slice(start, report.indexOf("\n}\n", start) + 2);
    return fn.length > 0 && /first\.thumbDataUrl \|\| first\.dataUrl/.test(fn) && /maxWidth: 120, maxHeight: 90, objectFit: "contain", borderRadius: 4/.test(fn) &&
      /Photos \$\{nums\.join/.test(fn) && !/objectFit: "cover"/.test(fn) && /\\u2014/.test(fn) && !/>None</.test(fn) && !/useBlobUrl|useRecordImage/.test(fn);
  })()
);
check(
  "the thumbnail is a link that opens the high-resolution image in a new tab (window opened synchronously, then pointed at the full-size blob)",
  /async function openHiRes/.test(report) && /window\.open\("", "_blank"\)/.test(report) && /fullPhotoBlob\(a, entityCode, visitId\)/.test(report) && /target="_blank"/.test(report)
);
check(
  "no photo block sits inside a table row any more: no rr-figs row, no data-keepnext, no in-table ReportFigure",
  !/rr-figs/.test(report) && !/data-keepnext/.test(report) && !/ReportFigure/.test(report)
);
check(
  "the Photo column is a fixed 130px",
  /photo: 130/.test(report) && /<th style=\{\{ width: w\.photo \}\}>Photo<\/th>/.test(report)
);
check(
  "voice-note metadata is never printed in the report",
  !/voice note/.test(report.replace(/\/\*[\s\S]*?\*\//g, ""))
);
check(
  "the separate Action & improvement plan section is gone from the report (Sarel, 1 Dec 2026)",
  !/withActionPlan/.test(report) && !/<SectionHeading>Action &amp; improvement plan/.test(report) && !/none captured for \{discipline\} yet/.test(report)
);
check(
  "a written plan is still carried in the findings tables, and its column is dropped when no row has one",
  /const hasPlan = list\.some\(\(f\) => f\.actionPlan\?\.trim\(\)\)/.test(report) && /\{hasPlan && <th/.test(report)
);
check(
  "Previous open findings collapses the same way when there are none",
  /<strong>Previous open findings:<\/strong> none from earlier audits/.test(report) && !/No findings from earlier audits were open/.test(report)
);
check(
  "the report takes evidenceItems as its own prop, scoped by the caller — not a second useEvidenceItems() call hidden inside the printable component",
  /evidenceItems: EvidenceItem\[\];/.test(report) && !/useEvidenceItems/.test(report)
);
check(
  "the report route passes it through from the real hook, same as every other store-backed prop it already forwards",
  /useEvidenceItems\(\)/.test(reportPage) && /evidenceItems={evidenceItems}/.test(reportPage)
);

/* ---- 10 · landscape + bigger photos — Sarel, looking at the first
   printed report: "include photos of decent size to see the image,
   maybe so landscape report." ------------------------------------------ */

check(
  "the page is A4 portrait (Sarel asked for the report back in portrait)",
  /size: A4 portrait;/.test(report) && !/size: A4 landscape;/.test(report)
);
check(
  "the optional photographic annexure is a 2-up grid of full-size images at the very end, captioned 'Figure N: system — summary', and starts a new page",
  (() => {
    const start = report.indexOf("function AnnexureFigure");
    const fn = start === -1 ? "" : report.slice(start, report.indexOf("\n}\n", start) + 2);
    return fn.length > 0 && /useRecordImage\(attachment, entityCode, visitId\)/.test(fn) && /Figure \{n\}: \{system \|\| "General"\} &mdash; \{sameAs \? `same finding as Figure \$\{sameAs\}; see the note there\.` : caption\}/.test(fn) &&
      /gridTemplateColumns: "1fr 1fr"/.test(report) && /photoAnnexure && annexureItems\.length > 0/.test(report) && /\.rr-annexure, \.rr-newpage \{ break-before: page/.test(report) && !/briefOf\(attachment\.caption/.test(fn);
  })()
);
check(
  "the photographic evidence section is on by default, switched by a checkbox on the report toolbar, and the PDF engine forces a page break before it",
  /photoAnnexure = false/.test(report) && /useState\(true\)/.test(reportPage) && /Include Photographic evidence section/.test(reportPage) && /photoAnnexure=\{annexure\}/.test(reportPage) && /\.rr-annexure/.test(src("lib", "reportPdf.ts"))
);
check(
  "page 1: when no finding has a root cause or impact the two zero tables are replaced by a muted 'Pending post-audit triage (0 of N evaluated)' pill",
  /categorised === 0/.test(report) && /Root Cause &amp; Impact Analysis:<\/strong> Pending post-audit triage \(0 of \{findings\.length\} evaluated\)/.test(report)
);
check(
  "Quick wins without any action plan splits the width 10% Ref / 30% Asset system / 60% Finding (15% Asset system when a plan column shares the row)",
  /"15%" : "30%"/.test(report) && /<th style=\{\{ width: "60%" \}\}>Finding<\/th>/.test(report) && /<th style=\{\{ width: "10%" \}\}>Ref<\/th>/.test(report)
);
check(
  "ids and check codes are scrubbed from finding text, evidence titles and previous-finding text before printing",
  /scrubCodes\(a\.filter/.test(report) && /scrubCodes\(e\.title/.test(report) && /scrubCodes\(r\.finding\)/.test(report) && !/e\.title \|\| e\.id/.test(report)
);
check(
  "the KPI row is exactly four cards, the 'How to read the counts and tags' explainer is gone, and an empty category is a 'None classified' chip (never 'Not assessed'), not an empty table",
  ["Total findings", "Immediate action required", "Routine / before next audit", "Evidence outstanding"].every((l) => report.includes(`label: "${l}"`)) &&
    !report.includes("How to read the counts and tags") && /function NoneChip/.test(report) && /None classified/.test(report) && !/count === 0 \? "Not assessed"/.test(report)
);
check(
  "the Action plan column is dropped when no row in the table has one",
  /const hasPlan = list\.some\(\(f\) => f\.actionPlan\?\.trim\(\)\)/.test(report) && /\{hasPlan && <th/.test(report)
);
check(
  "running header on pages 2+ and Page X of Y + timestamp + disclaimer footer in the @page margin boxes; margins 15mm 12mm",
  /size: A4 portrait;\s*margin: 15mm 12mm 15mm 12mm/.test(report) && /@page :first \{ @top-left \{ content: none; \} \}/.test(report) && /@top-left \{ content: "\$\{runningHead\}"/.test(report) &&
    /Audit report, updated as the audit progresses/.test(report) && /reportRunningHead\(\{ airportName: airport\.name/.test(report) && /TPJV/.test(src("lib", "reportIdentity.ts")) && !/Squawk Assurance/.test(report)
);
check(
  "the PDF is drawn in strips under the browser's canvas limit, never as one canvas of the whole report (a 46-page report came out as black pages)",
  (() => {
    const pdf = src("lib", "reportPdf.ts");
    const strip = /const STRIP = (\d+)/.exec(pdf);
    return !!strip && Number(strip[1]) * 2 < 32000 && /y: y0,/.test(pdf) && /x: 0,/.test(pdf) && !/docTop|docLeft/.test(pdf) && /height: h,/.test(pdf) && !/html2canvas\(root, \{\s*scale: SCALE,\s*backgroundColor: "#FFFFFF",\s*useCORS: true,\s*logging: false,\s*ignoreElements/.test(pdf) && /cropJpeg\(/.test(pdf);
  })()
);
check(
  "the downloaded PDF engine repeats the table header on continuation pages, draws a running header from the page's meta, and avoids orphan rows",
  (() => {
    const pdf = src("lib", "reportPdf.ts");
    return /header\?: string/.test(pdf) && /Page \$\{|Page " ?\+|of \$\{/.test(pdf) && /thead/.test(pdf) && /orphan|second-to-last|keepnext|data-keepnext/i.test(pdf) &&
      /header:/.test(reportPage);
  })()
);
check(
  "the screen preview's max-width is narrowed to match the portrait page, not left at the landscape 1200px",
  /max-width: 860px/.test(report) && !/max-width: 1200px/.test(report)
);


check(
  "a finding linked to an audit check reads 'REQUIREMENT:' (muted, upper) then 'DEFECT OBSERVED:' (lower); an unlinked one shows its text alone, with no empty requirement block",
  /function FindingCell/.test(report) && /REQUIREMENT:/.test(report) && /DEFECT OBSERVED:/.test(report) &&
    /if \(!req\) return <>\{body\}<\/>/.test(report) && !/findingText\(f, responses, requirementOf\)\}\s*<\/td>/.test(report)
);
check(
  "no check reference code (KSIA-…) or finding id is printed in any report table cell",
  !/\{f\.checkId\}/.test(report) && !/[^=$]\{f\.id\}/.test(report) && !/Asset system &amp; ref/.test(report)
);
check(
  "every report table drops its Action plan column when no row has a plan and caps it at 15% when some do (findings tables 28% Finding / 18% Root cause & impact without one, beside the 11% Ref and the fixed 130px Photo column)",
  /finding: "28%", cause: "18%"/.test(report) && /plan: "12%"/.test(report) && /\{hasPlan && <th style=\{\{ width: w\.plan \}\}>Action plan<\/th>\}/.test(report) &&
    /quickWins\.some\(\(f\) => f\.actionPlan\?\.trim\(\)\)/.test(report)
);
check(
  "the report's Finding cell names the audit check (reference without the airport prefix), its requirement, and its question when it has one",
  /AUDIT CHECK\{ref \? ` \$\{ref\}` : ""\} &mdash; REQUIREMENT:/.test(report) && /AUDIT QUESTION:/.test(report) && /checkRefOf\(f\.checkId\)/.test(report) && /checkOf=\{checkOf\}/.test(report)
);
check(
  "root causes and impacts sit under their own small-caps labels in the report, each group shown only when it has entries",
  /className="rr-taglabel">Possible root cause \/ contributing factor</.test(report) && /Not yet confirmed/.test(report) && /className="rr-taglabel">Impact</.test(report) && /\.rr-taglabel \{/.test(report)
);
check(
  "the report keeps what still needs evidence out of the non-compliances: its own section and count, a different label, and nothing printed twice",
  /findingTypeFor\(f\) === "needs-evidence"/.test(report) && /Requires evidence to verify &middot; \{evList\.length\}/.test(report) && /awaiting evidence/.test(report) && /INTERVIEW RESPONSE:/.test(report) && /stripRepeatedTail\(clean\(lead\), n\)/.test(report) && /data-testid="report-awaiting-evidence"/.test(report) && /findingTypeFor\(f\) !== "non-compliance" && findingTypeFor\(f\) !== "needs-evidence"/.test(report)
);
check(
  "a finding titled 'Seen on the walk' shows its comment, not the label",
  /isWalkHeading\(f\.title\) && !!f\.description\?\.trim\(\)/.test(report) && /!walkLabelled && f\.description/.test(report)
);
check(
  "the report counts its previous open findings as closed, partially closed, open (repeat) and not verified, on page one, below the timeline and above the notice, with the table kept below",
  /data-testid="report-prior-breakdown"/.test(report) && /priorBreakdown\(previous\.map/.test(report) && /label: "Not verified", n: b\.notVerified/.test(report) && /<PriorSummary previous=\{previous\} \/>/.test(report) && report.indexOf("<PriorSummary previous") > report.indexOf("Findings by timeline</SectionHeading>") && report.indexOf("<PriorSummary previous") < report.indexOf("Copyright and limitations")
);
check(
  "each finding is written out once: no separate register repeats the tables, Quick wins is a short linked list, one note says where nothing is assessed yet, and a photograph is never cropped",
  !/data-testid="report-register"/.test(report) && !/sec-register/.test(report) && /link=\{`f-\$\{f\.id\}`\}/.test(report) && /\(detail below\)/.test(report) && /have not yet been assessed/.test(report) && !/aspectRatio: "3 \/ 2", objectFit: "cover"/.test(report) && /effectiveDpi\(px, 85\)/.test(report)
);
check(
  "removing a photograph from a finding removes the record first, and freeing the file can neither block nor undo it (the Delete button did nothing)",
  (() => {
    const i = storeSrc.indexOf("removeFindingAttachment: (id, attachmentId) =>");
    const fn = storeSrc.slice(i, storeSrc.indexOf("addFindingProgress", i));
    return i > 0 && fn.indexOf("get().updateFinding(id") > 0 && fn.indexOf("get().updateFinding(id") < fn.indexOf("blobHeldElsewhere") && /try \{/.test(fn) && /photoLibrary \?\? \[\]/.test(fn) && /\(library \?\? \[\]\)\.some/.test(src("lib", "photoLibrary.ts"));
  })()
);
check(
  "each annexure figure names its asset system, the finding that cites it (with a link to that row), the section it is in and the audit check",
  /data-testid="annexure-where"/.test(report) && /Asset system:<\/strong>/.test(report) && /Referenced in:<\/strong>/.test(report) && /where: \{ ref: findingRef\(f\), anchor: `f-\$\{f\.id\}`/.test(report) && /Audit check:<\/strong>/.test(report)
);
check(
  "the triage panel puts a Compliance editor at the TOP (before Type): Audit check, ONE Inspection row (walk and review are the same rating, both written), Evidence, and an Overall; the finding's type follows",
  (() => {
    const panel = src("components", "ReviewRiskPanel.tsx");
    const top = panel.indexOf('data-testid="compliance-editor"');
    return top > 0 && top < panel.indexOf('<div className="mb-2 font-display text-[11px] font-semibold">Type</div>') && /editAxis\("compliance"/.test(panel) && /editAxis\("inspection"/.test(panel) && /editAxis\("evidence"/.test(panel) && !/editAxis\("(field|site)"/.test(panel) && !/Inspection \(walk\)|Site inspection \(review\)/.test(panel) && /setCheckField\(finding\.checkId, v\);\s*patchResponse\(finding\.checkId, \{ siteInspection: v \}\)/.test(panel) && /function typeForOverall/.test(panel) && /label="Overall"/.test(panel) && /current === "observation"\) return null/.test(panel);
  })()
);
check(
  "the large photo in the triage drawer carries its own labelled Delete photo button (two taps), not only the small X below it",
  (() => { const c = src("components", "Capture.tsx"); return /data-testid="photo-delete"/.test(c) && /Tap again to delete/.test(c) && /onInspect=\{onInspect \?\? \(\(\) => setOpen\(true\)\)\} onRemove=\{onRemove\}/.test(c); })()
);
check(
  "the report never prints the '(preview only: the original is not available on this device)' note under a photograph",
  !/preview only: the original is not available/.test(report)
);
check(
  "the full version: a page toggle passes the compliant notes in, the report lists them in their own section (never counted as findings, photos in the annexure), and the filename says Full",
  (() => {
    const pg = src("app", "report", "page.tsx"); const model = src("lib", "reportModel.ts");
    return /useCompliantFindings\(\)/.test(pg) && /data-testid="include-compliant"/.test(pg) && /compliantFindings=\{withCompliant \? compliantScoped : undefined\}/.test(pg) && /withCompliant \}\)/.test(pg) &&
      /compliantFindings\?: Finding\[\]/.test(report) && /id="sec-compliant"/.test(report) && /data-testid="report-compliant-notes"/.test(report) && /\[\.\.\.generalList, \.\.\.ncList, \.\.\.obsList, \.\.\.compliantList\]/.test(report) && /findingTypeFor\(f\) !== "compliant"\);/.test(report) &&
      /const findings = useMemo\(\(\) => allFindings\.filter\(\(f\) => !f\.internalOnly\)/.test(report) && /\$\{p\.withCompliant \? "_Full" : ""\}/.test(model);
  })()
);
check(
  "Export list prints this airport's own check number (never the KSIA- register id), localises ids in notes, and carries the check's requirement, question, evidence and ACSA reference",
  (() => {
    const pg = src("app", "(app)", "issues", "page.tsx");
    const i = pg.indexOf("function exportFindingsXlsx"); const fn = pg.slice(i, pg.indexOf("function IssuesRiskView", i));
    return i > 0 && /f\.checkId \? portalIdFor\(entityCode, f\.checkId\) : ""/.test(fn) && !/\n    f\.checkId \?\? "",/.test(fn) && /localiseRefsFor\(t \?\? "", entityCode\)/.test(fn) && /local\(f\.title\)/.test(fn) && /header: "Check requirement"/.test(fn) && /header: "Audit question"/.test(fn) && /header: "Evidence expected"/.test(fn) && /header: "ACSA reference"/.test(fn) && /ISSUES_FILTER_LABEL\[issuesFilter\], entityCode\)/.test(pg);
  })()
);
check(
  "report: page one has a per-asset-system breakdown (compliant, non-compliances, observations, awaiting evidence, findings) and page two opens with General comments, kept out of the detailed tables",
  (() => {
    const rp = src("components", "ReviewRiskReport.tsx"); const pg = src("app", "report", "page.tsx");
    return /data-testid="report-system-breakdown"/.test(rp) && /<th style=\{\{ textAlign: "right" \}\}>Compliant<\/th>/.test(rp) && /const systemRows = useMemo/.test(rp) &&
      /const isGeneral = \(f: Finding\) => !f\.checkId;/.test(rp) && /const ncList = detailed\.filter/.test(rp) && /const obsList = detailed\.filter/.test(rp) &&
      /data-testid="report-general-comments"/.test(rp) && rp.indexOf('data-testid="report-general-comments"') < rp.indexOf('id="sec-evreq"') && rp.indexOf('class' + 'Name="rr-newpage"') < rp.indexOf('data-testid="report-general-comments"') &&
      /compliantCounted=\{compliantScoped\}/.test(pg);
  })()
);
check(
  "triage: the compliance editor works on every audit-check row (also unanswered), edited rows stay in place with the panel open until it is closed or the filters change, and the table keeps a fixed order",
  (() => {
    const pg = src("app", "(app)", "issues", "page.tsx"); const pn = src("components", "ReviewRiskPanel.tsx"); const tb = src("components", "ReviewRiskTable.tsx");
    return /const editResponse =/.test(pn) && /\?\? getResponse\(finding\.checkId\)/.test(pn) && /\{finding\.checkId && editResponse && \(\s*<div data-testid="compliance-editor"/.test(pn) && /: "Not set"\}/.test(pn) &&
      /const \[pins, setPins\] = useState<Record<string, number>>/.test(pg) && /onOpenRow=\{pinRow\}/.test(pg) && /onPanelClosed=\{\(\) => setPins\(\{\}\)\}/.test(pg) && /setPins\(\{\}\);\s*\}, \[filterKey\]\)/.test(pg) &&
      /a\.checkId \?\? "~"\)\.localeCompare\(b\.checkId \?\? "~", undefined, \{ numeric: true \}\) \|\| a\.id\.localeCompare\(b\.id\)/.test(tb);
  })()
);
check(
  "report layout: page one runs header, headline numbers, per-system breakdown, timeline strip, previous findings, notice; page two lists general comments in ONE grouped table",
  (() => {
    const rp = src("components", "ReviewRiskReport.tsx"); const at = (k) => rp.indexOf(k);
    return at('data-testid="report-system-breakdown"') > at('className="report-card metric-box rr-card"') && at("<PriorSummary previous={previous} />") > at('data-testid="report-system-breakdown"') &&
      at("Copyright and limitations") > at("<PriorSummary previous={previous} />") && /categorised === 0 \? \(/.test(rp) && /className="rr-group"/.test(rp) &&
      /findingsTable\(generalList, \[/.test(rp) && !/report-general-system/.test(rp);
  })()
);
console.log(failures === 0 ? "\nREVIEW REPORT OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
