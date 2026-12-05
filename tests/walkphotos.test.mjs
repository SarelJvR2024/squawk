/* A FINDING'S PHOTOGRAPHS LIVE ON ITS WALK ITEM AND ITS CHECK (Sarel, 3 Dec 2026:
 * ORTIA's Triage and the Civil report showed none). withLinkedPhotos adds them
 * for display. Run: node --import ./tests/alias.mjs --experimental-transform-types tests/walkphotos.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withLinkedPhotos } from "../src/lib/walkPhotos.ts";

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
const P = (id) => ({ id, kind: "photo", name: id });
const F = (id, o = {}) => ({ id, entity: "FAOR", originVisit: "2026-09", attachments: [], ...o });

const f1 = F("F1");
const f2 = F("F2", { checkId: "C2", attachments: [P("own")] });
const f3 = F("F3", { fromItemId: "W3" });
const f4 = F("F4", { checkId: "C4", originVisit: "2026-05" });
const items = [
  { id: "W1", findingId: "F1", attachments: [P("w1a"), P("w1b"), { id: "v", kind: "voice" }] },
  { id: "W3", findingId: null, attachments: [P("w3")] },
];
const resp = { C2: { attachments: [P("own"), P("r2")] }, C4: { attachments: [P("r4")] } };
const out = withLinkedPhotos([f1, f2, f3, f4], items, resp, "2026-09");
check("a finding raised from a walk item shows that item's photographs, not its voice notes", out[0].attachments.map((a) => a.id).join() === "w1a,w1b");
check("a finding keeps its own photographs first and adds its check's, without repeating one", out[1].attachments.map((a) => a.id).join() === "own,r2");
check("an import-pack finding finds its item through fromItemId", out[2].attachments.map((a) => a.id).join() === "w3");
check("another visit's finding never borrows this visit's check photographs", out[3] === f4 && f4.attachments.length === 0);
check("nothing is written back: the original findings are untouched", f1.attachments.length === 0 && f2.attachments.length === 1);
const none = [f4];
check("nothing to add returns the very same array", withLinkedPhotos(none, [], resp, "2026-09") === none);
check("the Triage table and the report page both use it", /withLinkedPhotos\(ownFindings, adhocItems, responses, visitId\)/.test(src("components", "ReviewRiskTable.tsx")) && /withLinkedPhotos\(ownFindings, adhocItems, responses, visitId\)/.test(src("app", "report", "page.tsx")));
check("the drawer (ReviewRiskPanel) shows them too, reading its finding through it", /withLinkedPhotos\(\[findingProp\], adhocItems, responses, visitForPhotos\)/.test(src("components", "ReviewRiskPanel.tsx")));
check("the export is left alone: its photograph index already lists walk and check photographs from their own sources", !/withLinkedPhotos/.test(src("lib", "exports.ts")));

console.log(failures === 0 ? "\nWALK PHOTOS OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
