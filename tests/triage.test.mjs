/* AI TRIAGE (src/lib/triageSuggest.ts + the `triage` prompt) — behavioural.
 * The model is not called here: this proves what we SEND (context), what we
 * ACCEPT back (the parser rejects anything outside the app's vocabularies) and
 * what Accept all APPLIES. The live model is exercised by the eval in
 * docs/ai-triage-eval.md. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localiseRefs } from "../src/lib/reportText.ts";
import { isUnverifiedClaim, isInterviewClaim, hasStatedGapOrNote, hasSightedObservation, recordsSightingOrGap, splitMixedNote, stripRepeatedTail, isWalkHeading } from "../src/lib/interviewClaim.ts";
import { asksAboutReference, buildTriageContext, checkOverlap, parseStandards, parseTriage, patchFor, shortlistChecks, standardsAgreement, standardsFor, titleFollowsWording, wordingPatch } from "../src/lib/triageSuggest.ts";

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const prompts = fs.readFileSync(path.join(here, "..", "src", "lib", "assistPrompts.ts"), "utf8");
const table = fs.readFileSync(path.join(here, "..", "src", "components", "ReviewRiskTable.tsx"), "utf8");
const ui = fs.readFileSync(path.join(here, "..", "src", "components", "TriageSuggestions.tsx"), "utf8");
const panel = fs.readFileSync(path.join(here, "..", "src", "components", "ReviewRiskPanel.tsx"), "utf8");

const mkCheck = (id, discipline, system, requirement, question = null) => ({ id, discipline, system, area: system, assetClass: null, requirement, question, target: null, evidenceExpected: null });
const CHECKS = [
  mkCheck("KSIA-CIV-055", "Civil", "Concrete Structures", "Concrete surfaces shall be free of spalling, cracking and exposed reinforcement", "Assess surface condition of concrete"),
  mkCheck("KSIA-CIV-013", "Civil", "Fencing", "Perimeter and security fencing shall be intact and free of corrosion", "Is the fence intact?"),
  mkCheck("KSIA-CIV-019", "Civil", "Roofing", "Roof drainage shall be clear and roofs free of ponding water", "Is the roof draining?"),
  mkCheck("KSIA-CIV-021", "Civil", "Roofing", "Roof edge protection shall be in place", null),
  mkCheck("KSIA-ELE-001", "Electrical", "AGL", "All electricians shall be trained", null),
];
const F = (o = {}) => ({
  id: "F-X1", title: "", description: "", discipline: "Civil", system: "Roofing", area: "", checkId: null, findingType: "non-compliance",
  attachments: [], rootCauseCategories: [], impactAreas: [], originVisit: "v", ...o,
});

/* ---- shortlist ---- */
const sl = shortlistChecks(F({ description: "Water ponding on roof" }), CHECKS);
check("the shortlist is limited to the finding's discipline and ranks the roof-drainage check first", sl.every((c) => c.discipline === "Civil") && sl[0].id === "KSIA-CIV-019");
check("the shortlist searches the whole discipline, so a roof finding filed under a records-only system still reaches the roof check", shortlistChecks(F({ system: "Records", description: "Water ponding on roof" }), [...CHECKS, mkCheck("KSIA-CIV-030", "Civil", "Records", "Job cards", null)])[0].id === "KSIA-CIV-019");
check("the shortlist is capped", shortlistChecks(F(), Array.from({ length: 40 }, (_, i) => mkCheck(`KSIA-CIV-${100 + i}`, "Civil", "Roofing", "x")), 12).length === 12);

/* ---- context ---- */
const linked = buildTriageContext({ airport: "Chief Dawid Stuurman International Airport", finding: F({ description: "Fence leaning", system: "Fencing", checkId: "KSIA-CIV-013" }), check: CHECKS[1], photoCaptions: ["Fence leaning towards the walkway"], transcripts: [] });
check("the context names the airport, discipline, asset system and the linked check's requirement and question", /Chief Dawid Stuurman/.test(linked.context) && /Discipline: Civil/.test(linked.context) && /Asset system: Fencing/.test(linked.context) && /Is the fence intact\?/.test(linked.context) && /CIV-013/.test(linked.context));
check("the airport prefix of a check id never reaches the model", !/KSIA/.test(linked.context));
check("photo captions and the photo count go in", /Fence leaning towards the walkway/.test(linked.context) && /Photographs attached: 0/.test(linked.context));
const unlinked = buildTriageContext({ airport: "X", finding: F({ description: "Water ponding on roof" }), allChecks: CHECKS, photoCaptions: [], transcripts: [] });
check("an unlinked finding gets a shortlist with exact ids, and says it is not linked", /NOT LINKED TO AN AUDIT CHECK/.test(unlinked.context) && /id KSIA-CIV-019/.test(unlinked.context) && unlinked.shortlist.length > 0);
check("speech fillers are also removed automatically and shown beside the verbatim text", /Uh, it, uh/.test(buildTriageContext({ airport: "X", finding: F({ description: "Uh, it, uh, is not working" }), photoCaptions: [], transcripts: [] }).context) && /removed automatically/.test(buildTriageContext({ airport: "X", finding: F({ description: "Uh, it, uh, is not working" }), photoCaptions: [], transcripts: [] }).context));
check("what is already set is passed so the model changes it only when the text contradicts it", /Timeline: Immediate/.test(buildTriageContext({ airport: "X", finding: F({ description: "x", timeline: "Immediate" }), photoCaptions: [], transcripts: [] }).context));

/* ---- parser ---- */
const good = JSON.stringify({
  finding: { text: "Water was ponding on the roof.", changed: true, kind: "observed", basis: "the note", extracted: { cause: "", recommendation: "" }, needsAuditor: [] },
  rootCauses: [{ category: "Maintenance backlog", reason: "drain not cleared", confidence: "medium" }, { category: "Invented cause", reason: "x", confidence: "high" }],
  rootCauseQuestion: "",
  impactAreas: [{ area: "Operations", reason: "r", confidence: "low" }, { area: "Made up", reason: "r", confidence: "high" }],
  timeline: { value: "Long term", reason: "r", confidence: "medium" },
  checkLink: { id: "KSIA-CIV-019", reason: "ponding", confidence: "high" },
  photoNotes: "",
});
const t = parseTriage(good, sl, "Water ponding on roof");
check("a root cause or impact outside the app's lists is dropped, never applied", t.rootCauses.length === 1 && t.rootCauses[0].category === "Maintenance backlog" && t.impactAreas.length === 1 && t.impactAreas[0].area === "Operations");
check("a check id that was not on the shortlist is dropped", parseTriage(good.replace("KSIA-CIV-019", "KSIA-CIV-999"), sl, "x").checkLink === null && t.checkLink?.id === "KSIA-CIV-019");
check("a timeline outside the three values is dropped", parseTriage(good.replace("Long term", "Soonish"), sl, "x").timeline === null);
check("'changed' is decided from the text, not taken on the model's word", parseTriage(good.replace("Water was ponding on the roof.", "Water ponding on roof"), sl, "Water ponding on roof").finding.changed === false);
check("JSON wrapped in a code fence or prose is still read", parseTriage("Here you go:\n```json\n" + good + "\n```", sl, "x").timeline?.value === "Long term");
check("an answer that is not the expected shape is refused with a readable sentence", (() => { try { parseTriage("I think this is fine.", sl, "x"); return false; } catch (e) { return /expected shape/.test(e.message); } })());

/* ---- patch (what Accept applies) ---- */
const f = F({ description: "Water ponding on roof", title: "Water ponding on roof" });
const all = patchFor(t, f, { onlyConfident: true });
check("Accept all applies the wording (also to an identical title), medium+ suggestions and a confident check link; it skips the low-confidence impact", all.description === "Water was ponding on the roof." && all.title === all.description && all.rootCauseCategories?.[0] === "Maintenance backlog" && !all.impactAreas && all.timeline === "Long term" && all.checkId === "KSIA-CIV-019");
check("a timeline already set is not overwritten by Accept all", patchFor(t, F({ description: "x", timeline: "Immediate" }), { onlyConfident: true }).timeline === undefined);
check("a restates-check finding never has its wording replaced", patchFor({ ...t, finding: { ...t.finding, kind: "restates-check" } }, f, { onlyConfident: true }).description === undefined);
check("existing root causes are kept when one is added", patchFor(t, F({ description: "x", rootCauseCategories: ["Other"] }), { onlyConfident: true }).rootCauseCategories.join() === "Other,Maintenance backlog");

/* ---- the prompt ---- */
check("the triage prompt is built from the app's own vocabularies, not typed twice", /ROOT_CAUSES/.test(prompts) && /IMPACT_AREAS/.test(prompts) && /TIMELINES/.test(prompts) && /triage: TRIAGE_PROMPT/.test(prompts));
check("the prompt tells the model what a finding is, to leave a check-question alone, to prefer null to a weak check match, and not to invent facts", /restates-check/.test(prompts) && /Prefer null with a reason to a weak match/.test(prompts) && /Never invent a fact|never invent a fact/.test(prompts) && /Making a good finding longer or more formal is a failure/.test(prompts));
check("the triage task thinks at 'medium' effort like the other judgement tasks", /export const JUDGEMENT: Task\[\] = \[\s*"triage"/.test(prompts));

check("the prompt keeps meta-commentary out of the finding text, and links a restated check while leaving root cause, impact and timeline empty", /remarks about the note itself/.test(prompts) && /link that check with "high" confidence/.test(prompts) && /leave "rootCauses" and "impactAreas" empty/.test(prompts));
check("a too-sparse finding still gets its improved wording applied; only a restated check keeps its text", patchFor({ ...t, finding: { ...t.finding, kind: "too-sparse" } }, f, { onlyConfident: true }).description === "Water was ponding on the roof.");

check("the prompt tells the model not to name the airport in the finding, to flag a different airport named in the note, to cap its questions at three and to write Afrikaans notes in English", /Do not name the airport in "text"/.test(prompts) && /name a DIFFERENT airport/.test(prompts) && /at most three short questions/.test(prompts) && /Afrikaans/.test(prompts) && /never mention the shortlist, check ids, id prefixes/.test(prompts));

/* ---- wiring ---- */
check("the bulk bar uses the triage engine with the airport's check list, and the old wording-only component is gone", /<BulkTriageSuggest/.test(table) && /allChecks=\{allChecks\}/.test(table) && !/function BulkSuggestWording/.test(table));
check("the review card has per-field Apply for root cause, impact, timeline and check link, and Accept all applies only confident suggestions", /label="Root cause"/.test(ui) && /label="Impact"/.test(ui) && /label="Timeline"/.test(ui) && /label="Audit check"/.test(ui) && /onlyConfident: true/.test(ui));
check("photographs go to the model only when the deployment sends them (vision on); otherwise the captions carry", /vision \? await photoImages/.test(ui));
check("the single-finding panel button uses the same engine", /assist\("triage"/.test(panel) && !/assist\(\s*"polish"/.test(panel));

/* ---- finding type: non-compliance or observation ---- */
const withType = (v, extra = {}) => JSON.stringify({ ...JSON.parse(good), ...extra, findingType: { value: v, reason: "does not depart from a requirement", confidence: "medium" } });
check("the model's finding type (non-compliance or observation) is read with its reason", parseTriage(withType("observation"), sl, "x").findingType?.value === "observation");
check("a finding type outside the two values is dropped", parseTriage(withType("banana"), sl, "x").findingType === null);
const restated = (ft) => JSON.stringify({ ...JSON.parse(good), finding: { ...JSON.parse(good).finding, kind: "restates-check", changed: false }, findingType: ft });
check("a note that only repeats the audit check is suggested as Compliant, even when the model gave no type", parseTriage(restated(null), sl, "x").findingType?.value === "compliant" && parseTriage(restated({ value: "", reason: "", confidence: "" }), sl, "x").findingType?.value === "compliant");
check("Accept all sets observation when the auditor has not chosen a type, but never overwrites one they chose", patchFor(parseTriage(withType("observation"), sl, "x"), F({ description: "x", findingType: undefined }), { onlyConfident: true }).findingType === "observation" && patchFor(parseTriage(withType("observation"), sl, "x"), F({ description: "x", findingType: "non-compliance" }), { onlyConfident: true }).findingType === undefined);
check("the prompt defines non-compliance and observation against the requirement and the review card has a Type row with its own Apply", /FINDING TYPE \("findingType"\)/.test(prompts) && /departure from a stated requirement/.test(prompts) && /label="Type"/.test(ui));
/* ---- the heading follows the cleaned wording; root causes are offered as options ---- */
check("a heading that is the raw note (or a clipped part of it) follows the cleaned wording", titleFollowsWording({ title: "Perimeter road not good condition.", description: "Perimeter road not good condition. Project is planned. Not all signs in place." }) && titleFollowsWording({ title: "", description: "x" }));
check("a short label that is a different thing is left alone", !titleFollowsWording({ title: "Fence", description: "The gate hinge was broken and the leaf dropped onto the road surface" }));
check("wordingPatch always puts the cleaned text in the heading as well, even over a different short label (roof canopy case), so the table shows the cleaned wording and one field explains the issue", wordingPatch({ title: "Road bad", description: "Road bad near the gate" }, "The road surface near the gate was damaged.").title === "The road surface near the gate was damaged." && wordingPatch({ title: "Roof canopy", description: "Sheeting loose at the north end" }, "New.").title === "New." && /patch\.title = s\.finding\.text;/.test(fs.readFileSync(path.join(here, "..", "src", "lib", "triageSuggest.ts"), "utf8")));
check("Accept all replaces the old heading with the cleaned wording", patchFor(parseTriage(good, sl, "x"), F({ title: "old note", description: "old note, worse", findingType: undefined }), { onlyConfident: true }).title === parseTriage(good, sl, "x").finding.text);
check("the prompt asks for two or three ranked root-cause options with low confidence where the text does not settle it, plus the question", /Offer the reviewer OPTIONS/.test(prompts) && /two or three categories/.test(prompts) && /rootCauseQuestion/.test(prompts));
check("each root-cause and impact option is a tappable tag with its own Add, and shows Added once held", /onApplyItem=\{\(c\) => apply\(f, \{ rootCauseCategories/.test(ui) && /onApplyItem=\{\(a\) => apply\(f, \{ impactAreas/.test(ui) && /Added/.test(ui));
check("every wording path updates the heading, in the table cleanup and in the single-finding panel", /wordingPatch\(f, text\)/.test(ui) && /wordingPatch\(f, suggested\.trim\(\)\)/.test(ui) && /wordingPatch\(finding,/.test(fs.readFileSync(path.join(here, "..", "src", "components", "ReviewRiskPanel.tsx"), "utf8")));

/* ---- POLICY & ICAO CHECK (job 7): a second opinion held against what the register cites ---- */
const STD_CHECK = {
  ...mkCheck("KSIA-CIV-013", "Civil", "Fencing", "Perimeter fencing shall be intact and free of corrosion", "Is the fence intact?"),
  target: "No breach larger than 150 mm",
  basis: "1. ICAO Annex 14 Vol I, Aerodrome Security 2. OHS Act 85 of 1993, GMR 2",
  basisConfidence: "medium", basisNote: "Cited at document level.",
  acsaRequirement: "Fence shall be maintained intact", acsaThreshold: "", acsaConflict: "",
  acsaDocs: [{ doc: "D090MAN", clause: "4.2", title: "Maintenance manual" }], complianceTest: null,
};
const REF = { specs: [{ text: "Gaps under the fence shall not exceed 150 mm", source: "S010 002M" }] };
const std = standardsFor(STD_CHECK, REF);
const ctx = buildTriageContext({ airport: "X", finding: F({ description: "Fence leaning", checkId: STD_CHECK.id }), check: STD_CHECK, reference: REF, photoCaptions: [], transcripts: [] });
check("a linked check's cited policies, ICAO and statute are numbered S1, S2… in the context, each once", std.sources.length >= 6 && std.sources[0].id === "S1" && new Set(std.sources.map((x) => x.id)).size === std.sources.length && /\[S1\] Audit check requirement/.test(ctx.context) && ctx.sources.length === std.sources.length);
check("ICAO is marked as named only, never quoted, and the source kinds are right", std.sources.some((x) => x.kind === "icao" && /Annex 14/.test(x.label)) && std.sources.some((x) => x.kind === "statute" && /OHS Act/.test(x.label)) && std.sources.some((x) => x.kind === "acsa" && /D090MAN cl\. 4\.2/.test(x.label)) && std.sources.some((x) => /150 mm/.test(x.label) && x.kind === "acsa") && /ICAO's own text is not held/.test(ctx.context));
check("a firm-citation caveat and the register note reach the model", /Citation firmness: medium/.test(ctx.context) && /Cited at document level/.test(ctx.context));
check("an unlinked finding is told there is no standards context, and gets no sources", unlinked.sources.length === 0 && /STANDARDS AND POLICY: none supplied/.test(unlinked.context));
check("with no ICAO line in the basis, the reference's ICAO citations are used instead", standardsFor({ ...STD_CHECK, basis: "1. SANS 10142" }, { icao: { status: "cited", items: ["ICAO Doc 9137 Part 9"] } }).sources.some((x) => x.kind === "icao" && /9137/.test(x.label)));
const withStd = (o) => JSON.stringify({ ...JSON.parse(good), standardsCheck: o });
const pS = (o, src = std.sources) => parseTriage(withStd(o), sl, "x", src).standardsCheck;
check("a verdict with real source ids is kept, with those sources attached", pS({ verdict: "non-compliance", sources: ["S1", "S3"], reason: "Fence leans into the walkway", gap: "", confidence: "medium" }).verdict === "non-compliance" && pS({ verdict: "non-compliance", sources: ["S1", "S3"], reason: "r", gap: "", confidence: "medium" }).sources.map((x) => x.id).join() === "S1,S3");
check("a source id the model invented is dropped, and a verdict left with none becomes cannot-judge, not a guess", pS({ verdict: "non-compliance", sources: ["S99"], reason: "r", gap: "", confidence: "high" }).verdict === "cannot-judge" && pS({ verdict: "non-compliance", sources: ["S99"], reason: "r", gap: "", confidence: "high" }).confidence === "low" && pS({ verdict: "compliant", sources: [], reason: "r", gap: "", confidence: "high" }).verdict === "cannot-judge");
check("citing an ICAO source marks the result unverified; citing only ACSA or the check does not", pS({ verdict: "non-compliance", sources: [std.sources.find((x) => x.kind === "icao").id], reason: "r", gap: "", confidence: "medium" }).icaoUnverified === true && pS({ verdict: "non-compliance", sources: ["S1"], reason: "r", gap: "", confidence: "medium" }).icaoUnverified === false);
check("a verdict outside the four values is dropped, a missing block is null, and a restated check gets none", pS({ verdict: "needs-evidence", sources: ["S1"] }) === null && parseTriage(good, sl, "x", std.sources).standardsCheck === null && parseTriage(withStd({ verdict: "observation", sources: ["S1"], reason: "r", gap: "", confidence: "low" }).replace('"kind":"observed"', '"kind":"restates-check"'), sl, "x", std.sources).standardsCheck === null);
check("cannot-judge is kept with its gap and carries no sources", (() => { const r = pS({ verdict: "cannot-judge", sources: ["S1"], reason: "No limit stated", gap: "Extent not recorded", confidence: "high" }); return r.verdict === "cannot-judge" && r.gap === "Extent not recorded" && r.sources.length === 0; })());
const sugg = (ft, sv) => ({ findingType: ft ? { value: ft } : null, standardsCheck: sv ? { verdict: sv } : null });
check("agreement: same reading agrees, a different one differs, cannot-judge says nothing, and it falls back to the recorded type", standardsAgreement(sugg("observation", "observation"), F()) === "agrees" && standardsAgreement(sugg("observation", "non-compliance"), F()) === "differs" && standardsAgreement(sugg(null, "cannot-judge"), F()) === "none" && standardsAgreement(sugg(null, "non-compliance"), F({ findingType: "non-compliance" })) === "agrees" && standardsAgreement(sugg(null, "observation"), F({ findingType: "non-compliance" })) === "differs");
check("Accept all never applies the standards verdict: it is a second opinion the reviewer applies row by row", (() => { const s = parseTriage(withStd({ verdict: "compliant", sources: ["S1"], reason: "r", gap: "", confidence: "high" }), sl, "x", std.sources); return patchFor(s, F({ description: "x", findingType: undefined }), { onlyConfident: true }).findingType === undefined; })());
check("the prompt adds job 7: numbered sources only, no ICAO clause from memory, cannot-judge preferred to a guess, and the schema carries standardsCheck", /Do seven jobs/.test(prompts) && /POLICY AND ICAO CHECK \("standardsCheck"\)/.test(prompts) && /never quote, paraphrase or number a clause/.test(prompts) && /Prefer "cannot-judge" to a guess/.test(prompts) && /"standardsCheck":\{"verdict"/.test(prompts));
check("the review card has a Policy & ICAO row with its own Apply, flags an ICAO clause to confirm, warns that Compliant leaves the report, and the run loads the check's reference notes", /label="Policy & ICAO"/.test(ui) && /confirm the clause before quoting/.test(ui) && /leaves the report/.test(ui) && /loadReference\(\)/.test(ui) && /parseTriage\(localiseRefsFor\(raw, entityCode\), shortlist, original\(f\), sources\)/.test(ui));

/* ---- a repeat of the audit check is most likely a compliance ---- */
const RQ = { question: "Is the fence intact and free of corrosion?", requirement: "Perimeter fencing shall be intact and free of corrosion", target: null };
check("checkOverlap: a note that is the check's own words scores high, an observation of the asset scores low, and a fragment scores nothing", checkOverlap("Is the fence intact and free of corrosion", RQ) >= 0.9 && checkOverlap("Perimeter fencing intact and free of corrosion", RQ) >= 0.7 && checkOverlap("Gate hinge broken, leaf dropped onto the road", RQ) < 0.3 && checkOverlap("fence", RQ) === 0 && checkOverlap("", RQ) === 0);
const ovl = buildTriageContext({ airport: "X", finding: F({ description: "Is the fence intact and free of corrosion", checkId: "KSIA-CIV-013" }), check: { ...CHECKS[1], ...RQ }, photoCaptions: [], transcripts: [] }).context;
check("the context tells the model the overlap as a figure, and calls 70% or more a repeat of the check", /Wording overlap: \d+% of the recorded note's words are the check's own words \(a repeat of the check/.test(ovl) && /Wording overlap: \d+% of the recorded note's words are the check's own words\./.test(buildTriageContext({ airport: "X", finding: F({ description: "Gate hinge broken, leaf dropped onto the road", checkId: "KSIA-CIV-013" }), check: { ...CHECKS[1], ...RQ }, photoCaptions: [], transcripts: [] }).context));
check("the model's own reason and a high confidence are kept for a repeated note, a low one is raised to medium, and the default is medium", (() => { const a = parseTriage(restated({ value: "compliant", reason: "Word for word the check's question", confidence: "high" }), sl, "x").findingType; const b = parseTriage(restated({ value: "compliant", reason: "r", confidence: "low" }), sl, "x").findingType; const c = parseTriage(restated(null), sl, "x").findingType; return a.confidence === "high" && /Word for word/.test(a.reason) && b.confidence === "medium" && c.confidence === "medium" && /repeats the audit check/.test(c.reason); })());
check("Compliant is accepted ONLY for a repeated note: for an observed condition the model's 'compliant' is dropped, so a real finding is never taken out of the report", parseTriage(withType("compliant"), sl, "x").findingType === null);
const rs = parseTriage(restated(null), sl, "x");
check("Accept all applies Compliant to a repeated note whose type the auditor has not chosen, never overwrites a type they chose, and leaves the wording alone", patchFor(rs, F({ description: "x", findingType: undefined }), { onlyConfident: true }).findingType === "compliant" && patchFor(rs, F({ description: "x", findingType: "non-compliance" }), { onlyConfident: true }).findingType === undefined && patchFor(rs, F({ description: "x", findingType: undefined }), { onlyConfident: true }).description === undefined);
check("the prompt says a repeat of the check is most likely a compliance, only when no failing condition is added, never for an observed condition, and the schema allows compliant", /MOST LIKELY A COMPLIANCE/.test(prompts) && /ONLY when the text states no departure/.test(prompts) && /Never set "compliant" for an observed condition/.test(prompts) && /compliant only for a note that repeats the check/.test(prompts) && /Wording overlap/.test(prompts));
check("the review card says the check was most likely met, offers Compliant in the Type row with its own Apply, and warns it leaves the report", /most likely met: see Type below/.test(ui) && /Compliant \(moves to internal notes, leaves the report\)/.test(ui) && !/Nothing observed yet, so no type to suggest/.test(ui));
const confirmed = (ft) => JSON.stringify({ ...JSON.parse(good), finding: { ...JSON.parse(good).finding, kind: "confirmation", changed: false }, findingType: ft });
const cf = parseTriage(confirmed(null), sl, "x");
check("a note that only records a discussion or confirmation is suggested as Compliant, with its own default reason", cf.finding.kind === "confirmation" && cf.findingType?.value === "compliant" && cf.findingType.confidence === "medium" && /discussion or confirmation/.test(cf.findingType.reason));
check("a confirmation takes no standards verdict, leaves the wording alone, and Accept all applies Compliant only where no type was chosen", cf.standardsCheck === null && patchFor(cf, F({ description: "x", findingType: undefined }), { onlyConfident: true }).findingType === "compliant" && patchFor(cf, F({ description: "x", findingType: "non-compliance" }), { onlyConfident: true }).findingType === undefined && patchFor(cf, F({ description: "x", findingType: undefined }), { onlyConfident: true }).description === undefined);
check("the prompt sends a discussion or confirmation to Compliant, never a note that mixes it with a gap, and the schema allows the kind", /ALSO A COMPLIANCE/.test(prompts) && /mixes a confirmation with a gap/.test(prompts) && /observed\|restates-check\|confirmation\|unverified-claim\|too-sparse/.test(prompts) && /deletes nothing/.test(prompts));
check("the review card explains a confirmation belongs in internal notes and disables Wording only for it", /records a discussion or a confirmation/.test(ui) && /kind === "confirmation"/.test(ui));
const CLAIM = "Interviewee reports regular inspections to identify issues and planned maintenance in place for planned work, aligned with Policy: D060 007M clause 4.4.1 (FOD Management Programme; team deployed daily). \u2014 The O R Tambo International Airport (FAOR) Foreign object debris (FOD) Management Programm.";
const claimJson = (kind, ft) => JSON.stringify({ ...JSON.parse(good), finding: { ...JSON.parse(good).finding, text: CLAIM, kind, changed: false }, findingType: ft });
check("an interviewee's statement with no gap and nothing sighted is an unverified claim; a stated Gap or Note, or a walkabout, is not", isUnverifiedClaim(CLAIM) && isInterviewClaim(CLAIM) && !isUnverifiedClaim(CLAIM + " Gap: testing twice a year is below clause 4.6.3.") && !isUnverifiedClaim("Interviewee reports X is done. Note: no ACSA clause sets a limit.") && !isUnverifiedClaim("Interviewee reports X. Walkabout: Photos confirm a crack.") && !isUnverifiedClaim("Seen on the walk. Oil leakage observed.") && hasStatedGapOrNote("Gap: x"));
const uc = parseTriage(claimJson("observed", { value: "non-compliance", reason: "r", confidence: "high" }), sl, CLAIM);
check("a claim that still needs evidence is Requires evidence to verify whatever the model said, with the wording left alone and no standards verdict", uc.finding.kind === "unverified-claim" && uc.findingType?.value === "needs-evidence" && uc.findingType.confidence === "medium" && uc.standardsCheck === null && /interviewee said/.test(uc.findingType.reason) && uc.finding.changed === false);
check("an interview note that states a gap stays an observed finding and keeps the model's type", (() => { const o = CLAIM + " Gap: testing twice a year is below clause 4.6.3."; const r = parseTriage(claimJson("observed", { value: "non-compliance", reason: "below the stated frequency", confidence: "medium" }), sl, o); return r.finding.kind === "observed" && r.findingType?.value === "non-compliance"; })());
check("Accept all sets Requires evidence on an untyped claim and on one the app listed as a non-compliance, but never over an observation or compliant", patchFor(uc, F({ description: CLAIM, findingType: undefined }), { onlyConfident: true }).findingType === "needs-evidence" && patchFor(uc, F({ description: CLAIM, findingType: "non-compliance" }), { onlyConfident: true }).findingType === "needs-evidence" && patchFor(uc, F({ description: CLAIM, findingType: "observation" }), { onlyConfident: true }).findingType === undefined && patchFor(uc, F({ description: CLAIM, findingType: "compliant" }), { onlyConfident: true }).findingType === undefined && patchFor(uc, F({ description: CLAIM, findingType: undefined }), { onlyConfident: true }).description === undefined);
check("the model is told the finding is not typed yet, and when its text is an interview claim", (() => { const { context } = buildTriageContext({ airport: "OR Tambo", finding: F({ description: CLAIM, title: CLAIM, findingType: undefined }), allChecks: CHECKS, photoCaptions: [], transcripts: [] }); return /not typed yet/.test(context) && /Interview note: .*waiting for evidence/.test(context); })());
check("the prompt sends a claim that needs evidence to needs-evidence, never non-compliance, and spares a note that states a gap or was sighted", /REQUIRES EVIDENCE TO VERIFY", NEVER A NON-COMPLIANCE/.test(prompts) && /unverified-claim/.test(prompts) && /Gap: testing twice a year/.test(prompts) && /walkabout, a photograph/.test(prompts) && /observed\|restates-check\|confirmation\|unverified-claim\|too-sparse/.test(prompts));
check("the review card explains it, offers Requires evidence in the Type row, calls an untyped row Not typed yet and disables Wording only", /not a non-compliance yet: it requires evidence to verify/.test(ui) && /Requires evidence to verify \(reported as awaiting evidence/.test(ui) && /"Not typed yet"/.test(ui) && /kind === "unverified-claim"/.test(ui) && /kind === "unverified-claim"/.test(panel));
check("a heading that repeats the clipped evidence request is stripped; one that does not is left alone", stripRepeatedTail("Interviewee reports X is done. \u2014 The daily foreign object debris (FOD) sweeping log for contact and remote stands for the I.", "The daily foreign object debris (FOD) sweeping log for contact and remote stands for the last month. More.") === "Interviewee reports X is done." && stripRepeatedTail("Interviewee reports X. \u2014 A different request altogether that is long enough.", "The daily foreign object debris sweeping log") === "Interviewee reports X. \u2014 A different request altogether that is long enough." && stripRepeatedTail("No dash here", "note") === "No dash here");
check("'Seen on the walk' is recognised as a label, with or without its full stop, and a real heading is not", isWalkHeading("Seen on the walk.") && isWalkHeading(" Seen on the walk ") && !isWalkHeading("Seen on the walk: cracked slab") && !isWalkHeading(""));
const SIGHTED = "Audit check: apron pavement free of cracks. Crack seen across the stand (from the photograph).";
const sj = parseTriage(claimJson("observed", { value: "needs-evidence", reason: "r", confidence: "high" }), sl, SIGHTED);
check("a sighted defect (Audit check: / from the photograph) or a stated gap is never auto-typed needs-evidence: left for a person to decide", sj.findingType === null && hasSightedObservation(SIGHTED) && recordsSightingOrGap("Gap: testing twice a year is below clause 4.6.3") && parseTriage(claimJson("observed", { value: "needs-evidence", reason: "r", confidence: "high" }), sl, "Gap: friction testing frequency not stated.").findingType === null && parseTriage(claimJson("observed", { value: "non-compliance", reason: "r", confidence: "high" }), sl, SIGHTED).findingType?.value === "non-compliance");
const MIXED = "Interviewee reports the apron is inspected daily and cracks are repaired, aligned with Policy. Audit check: apron pavement free of cracks. Crack seen across the stand (from the photograph).";
const sp = splitMixedNote(MIXED);
check("a note holding an interviewee claim AND a sighting splits in two; a pure claim, a pure sighting and a leading marker do not", sp !== null && /^Interviewee reports/.test(sp.claim) && /Aligned with Policy|aligned with Policy/.test(sp.claim) && /^Audit check:/.test(sp.sighted) && !/Audit check/.test(sp.claim) && splitMixedNote(CLAIM) === null && splitMixedNote("Audit check: crack seen across the stand, from the photograph") === null);
check("the review card offers the split only on the reviewer's press, keeps the claim as Requires evidence and leaves the sighted row untyped", /data-testid="split-row"/.test(ui) && /Split into two findings/.test(ui) && /findingType: "needs-evidence"/.test(ui) && /findingType: undefined/.test(ui));
const CODES = ["KSIA", "ORTIA", "CTIA", "CO"];
check("another airport's check id is rewritten to this airport's; finding refs and plain words are left alone", localiseRefs("KSIA-PSR-036 — Contractor agreements; see CTIA-ELE-005 and ORT-CIV-F-012", "ORTIA", CODES) === "ORTIA-PSR-036 — Contractor agreements; see ORTIA-ELE-005 and ORT-CIV-F-012" && localiseRefs("ORTIA-PSR-036 stays", "ORTIA", CODES) === "ORTIA-PSR-036 stays");
check("the model is never given a foreign id, and a question about a reference or its prefix is dropped", (() => {
  const f = { id: "x", title: "KSIA-PSR-036 \u2014 Contractor agreements", description: "Audit check: done per project.", discipline: "Process Safety & Risk", system: "", attachments: [] };
  const c = buildTriageContext({ airport: "O.R. Tambo International Airport", finding: f, photoCaptions: [], transcripts: [], localise: (t) => localiseRefs(t, "ORTIA", CODES) }).context;
  const raw = JSON.stringify({ finding: { text: "Done per project.", kind: "restates-check", needsAuditor: ["The reference begins KSIA; this audit is at O.R. Tambo. Is that a comparison or a mistake?", "Were the permits produced on the day?"] } });
  const p = parseTriage(raw, [], "Done per project.");
  return !/KSIA/.test(c) && /ORTIA-PSR-036/.test(c) && asksAboutReference("The reference begins KSIA") && !asksAboutReference("Were the permits produced on the day?") && p.finding.needsAuditor.length === 1 && /permits/.test(p.finding.needsAuditor[0]);
})());
check("the review card shows and sends localised ids, and the prompt forbids asking about references", /localiseRefsFor\(raw, entityCode\)/.test(ui) && /localise: \(t\) => localiseRefsFor/.test(ui) && /never ask the auditor about a reference, its prefix or its airport code/i.test(fs.readFileSync(path.join(here, "../src/lib/assistPrompts.ts"), "utf8")));
console.log(failures === 0 ? "\nAI TRIAGE OK" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
