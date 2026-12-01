/* TRIAGE VOICE NOTES (Sarel, 1 Dec 2026): a check's voice note and its
 * transcript must be visible on the Triage row, transcribable one by one, and
 * transcribable in bulk from the Triage toolbar. Screen and component pinned.
 * Run: node --import ./tests/alias.mjs tests/triage-voice.test.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond) => { if (cond) console.log(`PASS  ${name}`); else { failures++; console.log(`FAIL  ${name}`); } };
const comp = src("components", "CheckVoiceNotes.tsx");
const table = src("components", "ReviewRiskTable.tsx");
const page = src("app", "(app)", "issues", "page.tsx");
check("the row reads the check's own voice notes (response attachments) and the finding's", /chk\.attachments/.test(comp) && /f\.attachments/.test(comp));
check("a transcript is shown on the row", /data-testid="voice-transcript"/.test(comp));
check("a note with no transcript gets its own Transcribe button", /data-testid="transcribe-one"/.test(comp));
check("a check's note is saved through updateAttachment, a finding's through updateFindingAttachment", /updateAttachment\(o\.checkId/.test(comp) && /updateFindingAttachment\(o\.id/.test(comp));
check("a recording with no stored audio is labelled, not given a button", /no audio stored/.test(comp) && /!a\.unavailable/.test(comp));
check("transcripts are stored verbatim, source 'service'", /transcriptSource: "service"/.test(comp));
check("the table renders the voice notes under the finding text", /<CheckVoiceNotes f=\{f\} chk=\{voiceOwner/.test(table));
check("the Triage toolbar has a bulk transcribe button over the rows in view", /<TranscribeAllVoiceNotes rows=\{riskViewFindings\}/.test(page) && /data-testid="transcribe-all"/.test(comp));
check("bulk counts each recording once", /seen\.has\(n\.a\.id\)/.test(comp));
check("bulk has a double-fire guard", /guard\.current/.test(comp));
check("the Location column is named Discipline / Asset system", />Discipline \/ Asset system<\/th>/.test(table));
check("a compliant row never repeats the audit check in the Finding column", /findingType === "compliant" \? f\.description/.test(table) && /data-testid="no-notes"/.test(table));
const detail = src("components", "CheckDetail.tsx");
const cap = src("components", "Capture.tsx");
check("a raised issue can be deleted from the check screen (soft delete)", /data-testid="delete-issue"/.test(detail) && /removeFinding\(f\.id\)/.test(detail));
check("the check's internal note can be deleted", /data-testid="delete-internal-note"/.test(detail) && /internalNote: ""/.test(detail));
check("moving a transcript into an issue or internal note marks it used and minimises the card", /usedAs: "issue"/.test(cap) && /usedAs: "internal"/.test(cap) && /data-testid="voice-used"/.test(cap));
check("audio missing from this device is explained, not blamed on old captures", /data-testid="audio-not-on-device"/.test(cap));
check("the Interview/Evidence/Walk row sits above the toolbar of sheet buttons", detail.indexOf("THE THREE CHANNEL ROWS") < detail.indexOf("ONE TOOLBAR, NOT TWO ROWS"));
check("Triage icons read progress fields (interviewDone, fieldDoneAt, evidence items), not compliance colours", /interviewDone/.test(src("lib", "triageStatus.ts")) && /fieldDoneAt/.test(src("lib", "triageStatus.ts")) && !/"bad"/.test(src("lib", "triageStatus.ts").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")));
check("the open Evidence list and a half-typed request are remembered for the tab, so they cannot vanish", /readDraft\(`sheet\./.test(detail) && /evreq\./.test(src("components", "CheckStandardsSheets.tsx")) && /sessionStorage/.test(src("lib", "sessionDraft.ts")));
check("the detailed note shows under the heading in the Triage Finding column and as its own paragraph in the report", /data-testid="finding-note"/.test(table) && /data-testid="report-finding-note"/.test(src("components", "ReviewRiskReport.tsx")));
check("Export list produces an .xlsx workbook, not a CSV", /function exportFindingsXlsx/.test(page) && /downloadWorkbook\(/.test(page) && !/text\/csv/.test(page));
check("a check's voice notes show once per check, not on every row that points at it", /voiceOwner/.test(table) && /m\.set\(f\.checkId, f\.id\)/.test(table));
check("dates shown to the user use the local day, not UTC (no 00:00-02:00 SAST off-by-one)", ["app/report/page.tsx", "components/ReviewRiskReport.tsx", "components/SyncPanel.tsx", "lib/exports.ts"].every((f) => !/toISOString\(\)\.slice\(0, 10\)/.test(fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"))) && !/toISOString/.test(fs.readFileSync(new URL("../src/lib/xlsx.ts", import.meta.url), "latin1")));
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nTRIAGE VOICE OK");
