/* FIND AND MERGE DUPLICATE FINDINGS (Sarel, 28 Nov 2026) — the pure logic, the
 * prompt rules and the wiring. The model's own judgement is tested by hand on
 * the preview; what is pinned here is everything around it: that ids are
 * validated, that a merge keeps every fact, root cause, impact and photo, and
 * that it can be undone. Run: node --import ./tests/alias.mjs tests/dedupe.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bodyOf, buildDedupeContext, localClusters, mergePatch, parseDedupe, photoSummary, pickKeep, similarity } from "../src/lib/dedupe.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

const F = (id, o = {}) => ({ id, title: "", description: "", discipline: "Civil", system: "Roads", attachments: [], ...o });
const A = (id, o = {}) => ({ id, kind: "photo", name: id, blobKey: id, ...o });

const a = F("F-AAAAA", { checkId: "KSIA-CIV-061", description: "Pothole approximately 400 mm across and 60 mm deep on the service road near the fuel farm gate.", attachments: [A("p1", { caption: "Pothole", location: "fuel farm gate" })], rootCauseCategories: ["Maintenance backlog"], timeline: "Before next audit" });
const b = F("F-BBBBB", { description: "Service road near fuel farm gate has a pothole, about 400mm wide.", checkId: "KSIA-CIV-061", attachments: [A("p2")], impactAreas: ["Operations"], timeline: "Immediate", critical: true });
const c = F("F-CCCCC", { description: "Cracking along the taxiway B centreline between holding points.", system: "Taxiways" });
const d = F("F-DDDDD", { description: "Rubber deposits on the runway 08 touchdown zone.", system: "Runway" });

/* ---- local rule ---- */
check("wording that describes the same pothole scores high, unrelated defects low", similarity(bodyOf(a), bodyOf(b)) >= 0.4 && similarity(bodyOf(a), bodyOf(c)) < 0.2);
const lc = localClusters([a, b, c, d]);
check("the wording rule groups the two pothole findings and leaves the others", lc.length === 1 && lc[0].members.length === 2 && lc[0].members.includes("F-AAAAA") && lc[0].members.includes("F-BBBBB"));
check("it keeps the one linked to an audit check or with the most specific facts", ["F-AAAAA", "F-BBBBB"].includes(lc[0].keep) && pickKeep([a, b]).id === "F-AAAAA");
check("without a shared audit check the rule stays conservative: 0.46 overlap alone is not enough to propose a merge", localClusters([{ ...a, checkId: undefined }, b]).length === 0);
check("findings in different asset systems are never grouped by the rule", localClusters([F("1", { description: "pothole at gate", system: "Roads" }), F("2", { description: "pothole at gate", system: "Aprons" })]).length === 0);

/* ---- parse ---- */
const good = JSON.stringify({ clusters: [{ members: ["F-AAAAA", "F-BBBBB", "F-ZZZZZ"], keep: "F-AAAAA", kind: "duplicate", confidence: "high", reason: "Same pothole.", mergedText: "A pothole 400 mm across and 60 mm deep was present near the fuel farm gate.", photoAdvice: "Two photos, one place." }, { members: ["F-CCCCC", "F-DDDDD"], keep: "F-NOPE", kind: "weird", confidence: "sure", mergedText: "" }, { members: ["F-AAAAA", "F-CCCCC"] }] });
const pc = parseDedupe("```json\n" + good + "\n```", [a, b, c, d]);
check("fences are tolerated and an invented id is dropped from a cluster", pc.length === 2 && pc[0].members.join() === "F-AAAAA,F-BBBBB");
check("a finding can only be in one cluster (the third cluster re-using a finding is ignored)", pc.every((x) => !x.members.includes("F-AAAAA") || x === pc[0]) && pc.length === 2);
check("an unknown 'keep' falls back to the best member; unknown kind becomes same-pattern and is never pre-merged; unknown confidence becomes low", pc[1].keep !== "F-NOPE" && pc[1].kind === "same-pattern" && pc[1].confidence === "low");
check("empty merged text falls back to the kept finding's own words", pc[1].mergedText === bodyOf([c, d].find((x) => x.id === pc[1].keep)));
check("garbage or non-JSON returns no clusters rather than throwing", parseDedupe("sorry", [a, b]).length === 0 && parseDedupe('{"clusters":"x"}', [a, b]).length === 0);

/* ---- merge patch ---- */
const aNoCheck = { ...a, checkId: undefined };
const p = mergePatch(aNoCheck, [aNoCheck, b], "Merged text.");
check("merged wording, the union of impacts, the most urgent timeline, critical, and the check link all carry over", p.description === "Merged text." && p.impactAreas?.join() === "Operations" && p.timeline === "Immediate" && p.critical === true && p.checkId === "KSIA-CIV-061");
check("root causes the kept finding already had are not lost", !p.rootCauseCategories || p.rootCauseCategories.includes("Maintenance backlog"));
check("nothing that does not change is in the patch", mergePatch(a, [a], bodyOf(a)).description === undefined && Object.keys(mergePatch(a, [a], bodyOf(a))).length === 0);
check("an observation merged with a non-compliance becomes a non-compliance", mergePatch(F("o", { findingType: "observation", description: "x" }), [F("o"), F("n", { findingType: "non-compliance" })], "x").findingType === "non-compliance");

/* ---- citedDocs / rootCauseNote / rootCauseConfirmed / actionPlan — found
   missing by the standing sync-integrity review: an absorbed finding is
   soft-deleted on merge (same Finding.deletedAt removeFinding already
   uses), so anything only it carried would otherwise vanish from the
   hazard's SharePoint row and the workbook export the moment the merge
   lands, with nothing to flag it. Same union/join shapes
   findingRiskFieldsFor() already uses for the hazard-level aggregation
   of these exact fields. ------------------------------------------------ */

const bare = F("F-KEEP", { description: "x" });
const withExtras = F("F-MEMBER", {
  citedDocs: [{ doc: "B170", clause: "001M", title: null }],
  rootCauseNote: "Drainage fault",
  rootCauseConfirmed: true,
  actionPlan: "Replace the fire water pump diesel engine",
});
const mergedIn = mergePatch(bare, [bare, withExtras], "x");
check(
  "a cited procedure only the absorbed finding carried is not lost",
  mergedIn.citedDocs?.length === 1 && mergedIn.citedDocs[0].doc === "B170" && mergedIn.citedDocs[0].clause === "001M"
);
check("a root-cause note only the absorbed finding carried is not lost", mergedIn.rootCauseNote === "Drainage fault");
check("root-cause confirmed carries over if ANY member was confirmed and the keeper wasn't", mergedIn.rootCauseConfirmed === true);
check("an action plan only the absorbed finding carried is not lost", mergedIn.actionPlan === "Replace the fire water pump diesel engine");

const bothExtras = F("F-KEEP2", {
  citedDocs: [{ doc: "B170", clause: "001M", title: null }],
  rootCauseNote: "Drainage fault",
  actionPlan: "Install the missing fire suppression",
});
const otherExtras = F("F-MEMBER2", {
  citedDocs: [{ doc: "B170", clause: "001M", title: null }, { doc: "J050", clause: null, title: null }],
  rootCauseNote: "No maintenance log found",
  actionPlan: "Install the missing fire suppression",
});
const mergedBoth = mergePatch(bothExtras, [bothExtras, otherExtras], "x");
check(
  "citedDocs the kept finding already had are kept, and the identical citation is not duplicated",
  mergedBoth.citedDocs?.length === 2 && mergedBoth.citedDocs.some((d) => d.doc === "J050")
);
check(
  "a root-cause note joins DISTINCT notes, not the one the kept finding already had alone",
  mergedBoth.rootCauseNote === "Drainage fault | No maintenance log found"
);
check("an action plan identical on both members is not duplicated", mergedBoth.actionPlan === undefined);
check(
  "none of the four appear in the patch when nothing changes",
  mergePatch(withExtras, [withExtras], bodyOf(withExtras)).citedDocs === undefined &&
    mergePatch(withExtras, [withExtras], bodyOf(withExtras)).rootCauseNote === undefined &&
    mergePatch(withExtras, [withExtras], bodyOf(withExtras)).rootCauseConfirmed === undefined &&
    mergePatch(withExtras, [withExtras], bodyOf(withExtras)).actionPlan === undefined
);

/* ---- photos ---- */
const s = photoSummary([a, b, F("F-E", { attachments: [A("p1"), { id: "v", kind: "voice", name: "v" }] })]);
check("photo summary counts photographs and voice notes, and the identical files that would be dropped", s.photos === 3 && s.voice === 1 && s.sameFile === 1);

/* ---- context ---- */
const ctx = buildDedupeContext({ airport: "Test Airport", discipline: "Civil", findings: [a, b], checksById: new Map([["KSIA-CIV-061", { id: "KSIA-CIV-061" }]]) });
check("the context names the discipline, every finding id, its check ref, photo captions and locations", /Discipline: Civil/.test(ctx) && /\[F-AAAAA\]/.test(ctx) && /\[F-BBBBB\]/.test(ctx) && /audit check: CIV-061/.test(ctx) && /Photograph 1: Pothole — at fuel farm gate/.test(ctx));

/* ---- prompt + wiring ---- */
const prompts = src("lib", "assistPrompts.ts");
check("the prompt separates one defect recorded twice from the same kind of defect in different places, and forbids inventing", /NOT duplicates, whatever the wording/.test(prompts) && /same-pattern/.test(prompts) && /Never invent one/.test(prompts) && /Do not add a cause/.test(prompts));
check("the prompt asks for photo advice from captions and says not to describe photographs it cannot see", /"photoAdvice"/.test(prompts) && /Do not describe photographs you cannot see/.test(prompts));
const store = src("lib", "store.ts");
check("the store merges softly: absorbed findings are flagged deleted and emptied, never removed, and the kept one records the merge", /mergeFindings: \(keepId, absorbedIds, patch\)/.test(store) && /deletedAt: at, deletedBy: s\.auditor, mergedInto: keepId/.test(store) && /mergedFrom: \[\.\.\.\(f\.mergedFrom \?\? \[\]\), record\]/.test(store));
check("a merge moves photographs by reference (same stored file), skips the very same file twice and mints a fresh reference in the kept finding's own sequence", /if \(a\.blobKey && seen\.has\(a\.blobKey\)\) continue/.test(store) && /ref: nextPhotoRef\(keepId, moved\)/.test(store) && !/delBlob/.test(store.slice(store.indexOf("mergeFindings: (keepId, absorbedIds"), store.indexOf("restoreFinding: (id) =>"))));
check("undoMerge restores the absorbed findings whole and the kept finding's own fields, and takes the moved attachments back off it", /undoMerge: \(keepId, at\)/.test(store) && /\.\.\.rec\.survivorBefore/.test(store) && /movedOut\.has\(a\.id\)/.test(store));
const comp = src("components", "DuplicateFinder.tsx");
const table = src("components", "ReviewRiskTable.tsx");
check("the Triage toolbar carries the Find duplicates tool", /<DuplicateFinder findings=\{findings\} entityCode=\{entityCode\} checksById=\{checksById\} \/>/.test(table));
check("the tool scans one discipline or all, runs the AI with a rule-based fallback, and every merge has Undo", /assist\(\s*"dedupe"/.test(comp) && /localClusters\(chunk\)/.test(comp) && /Undo merge/.test(comp) && /byDiscipline/.test(comp));
check("a same-pattern cluster is recommended to stay separate and is never in 'merge all high-confidence'", /Recommended: keep these separate/.test(comp) && /kind === "duplicate" && c\.cluster\.confidence === "high"/.test(comp));
check("the photo recommendation is on screen and the merged wording is editable before merging", /Photographs and voice notes:/.test(comp) && /Merged wording \(edit before merging\)/.test(comp));

console.log(failures === 0 ? "\nDUPLICATES OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
