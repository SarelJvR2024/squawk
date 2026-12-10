import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* THE RESULT MODEL, 10 Dec 2026 (docs/check-results.md): three channels, each
   with a done state and one of four results; the check's overall result is the
   worst answered one. */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");
let failures = 0;
const check = (name, ok, note) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !note ? "" : `  [${note}]`}`);
  if (!ok) failures++;
};

const { checkOverall, channelResults, inspectionOf, RESULT_LABEL, RESULT_ORDER } = await import("../src/lib/checkResults.ts");
const { reviewCombinedCompliance } = await import("../src/lib/review.ts");

check("the four results, in button order", RESULT_ORDER.join(",") === "C,NV,NC,OBS");
check(
  "the four words are Compliant / Needs evidence / Non-compliant / Observation",
  RESULT_LABEL.C === "Compliant" && RESULT_LABEL.NV === "Needs evidence" && RESULT_LABEL.NC === "Non-compliant" && RESULT_LABEL.OBS === "Observation"
);
check("nothing answered reads as null, not as Compliant", checkOverall(undefined) === null && checkOverall({}) === null);
check("one answered channel is the overall", checkOverall({ compliance: "C" }) === "C");
check("Non-compliant beats everything", checkOverall({ compliance: "C", evidenceVerdict: "NV", fieldCompliance: "NC" }) === "NC");
check("Needs evidence beats Observation and Compliant", checkOverall({ compliance: "OBS", evidenceVerdict: "NV", fieldCompliance: "C" }) === "NV");
check("Observation beats Compliant", checkOverall({ compliance: "C", evidenceVerdict: "C", fieldCompliance: "OBS" }) === "OBS");
check("all compliant is compliant", checkOverall({ compliance: "C", evidenceVerdict: "C", fieldCompliance: "C" }) === "C");
check("an N/A channel is ignored, by flag", checkOverall({ compliance: "C", evidenceVerdict: "NC", evidenceNA: true }) === "C");
check("an N/A channel is ignored, by value", checkOverall({ compliance: "N/A", fieldCompliance: "OBS" }) === "OBS");
check("the reviewer's site inspection wins over the walk's own", inspectionOf({ siteInspection: "NC", fieldCompliance: "C" }) === "NC" && inspectionOf({ fieldCompliance: "C" }) === "C");
check("channelResults reports each channel", JSON.stringify(channelResults({ compliance: "C", walkNA: true, fieldCompliance: "NC" })) === JSON.stringify({ interview: "C", evidence: null, walk: null }));
check("the shared ranking agrees: NC > NV > OBS > C", reviewCombinedCompliance("OBS", "C", null) === "OBS" && reviewCombinedCompliance("OBS", "NV", "C") === "NV" && reviewCombinedCompliance("OBS", "NC", "NV") === "NC");

const types = src("lib", "types.ts");
const channels = src("components", "CheckChannels.tsx");
const detail = src("components", "CheckDetail.tsx");
const store = src("lib", "store.ts");
check("Compliance includes OBS", /export type Compliance = "C" \| "NC" \| "N\/A" \| "NV" \| "OBS";/.test(types));
check("each channel card has a Done toggle, an N/A and a four-result radiogroup", /aria-pressed=\{done && !na\}/.test(channels) && /aria-pressed=\{na\}/.test(channels) && /role="radiogroup"/.test(channels));
check("choosing an interview result marks the discussion done", /if \(v\) patch\(check\.id, \{ interviewDone: true, interviewNA: false \}\)/.test(detail));
check("Evidence + Needs evidence marks evidence NOT done; any other evidence result marks it done", /v && v !== "NV" \? \{ evidenceDone: true \}/.test(detail) && /v === "NV" \? \{ evidenceDone: false \}/.test(detail));
check("the Walk done toggle writes fieldDoneAt, and a walk result marks it done", /fieldDoneAt: r\.fieldDoneAt \? null : Date\.now\(\)/.test(detail) && /v && !r\.fieldDoneAt \? \{ fieldDoneAt: Date\.now\(\) \}/.test(detail));
check("a walk result keeps the reviewer's site inspection equal when it is set", /r\.siteInspection != null \? \{ siteInspection: v \}/.test(detail));
check("the bottom bar shows the derived overall result, not a second set of buttons", /data-testid="check-overall"/.test(detail) && /checkOverall\(r\)/.test(detail));
check("Observation has hotkey 7; 4 and 5 stay retired", /key: "OBS",\s*hotkey: "7"/.test(detail) && !/hotkey: "4"/.test(detail) && !/hotkey: "5"/.test(detail));
check("Non-compliant and Observation both raise a finding from the interview", /c === "NC" \|\| c === "OBS"/.test(store) && /c === "OBS" \? "observation" : undefined/.test(store));
check("Triage turns an Observation overall into an observation finding", /overall === "OBS"\) return "observation"/.test(src("components", "ReviewRiskPanel.tsx")));
check("the inspection control offers five segments including Observation", /key: "OBS", label: "Observation"/.test(src("components", "OutcomeControl.tsx")) && /grid-cols-5/.test(src("components", "OutcomeControl.tsx")));
check("the Summary export has an Observation column", /header: "Observation"/.test(src("lib", "exports.ts")) && /count\("OBS"\)/.test(src("lib", "exports.ts")));
check("the rule is written down in docs/check-results.md", fs.existsSync(path.join(here, "..", "docs", "check-results.md")) && /Non-compliant > Needs evidence > Observation > Compliant/.test(fs.readFileSync(path.join(here, "..", "docs", "check-results.md"), "utf8")));

console.log(`\n${failures === 0 ? "CHECK-RESULTS OK" : `${failures} FAILURES`}`);
process.exit(failures ? 1 : 0);
