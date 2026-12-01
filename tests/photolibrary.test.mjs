/* PHOTO LIBRARY (Sarel, 28 Nov 2026) — photographs kept without raising a
 * finding, tagged with a discipline and asset system, and picked later from
 * Raise a finding. Pure rules are run; the store and screens are pinned.
 * Run: node --import ./tests/alias.mjs tests/photolibrary.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UNSORTED, blobHeldElsewhere, filterLibrary, libraryFor, suggestFor, usedBy } from "../src/lib/photoLibrary.ts";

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

const P = (id, o = {}) => ({
  id, entity: "FAOR", discipline: "", system: "", createdAt: 1, createdBy: "S",
  attachment: { id: `a-${id}`, kind: "photo", name: id, blobKey: `b-${id}` }, ...o,
});
const F = (id, atts = [], o = {}) => ({ id, attachments: atts, ...o });

const p1 = P("LP-1", { discipline: "Civil", system: "Roads", createdAt: 10, attachment: { id: "a1", kind: "photo", name: "x", blobKey: "b1", caption: "Pothole at gate" } });
const p2 = P("LP-2", { discipline: "Civil", system: "Drainage", createdAt: 30 });
const p3 = P("LP-3", { createdAt: 20 });
const p4 = P("LP-4", { entity: "FAPE", createdAt: 40 });
const p5 = P("LP-5", { deletedAt: 5, createdAt: 50 });
const lib = [p1, p2, p3, p4, p5];
const findings = [F("F-1", [{ id: "x", kind: "photo", name: "n", fromLibraryId: "LP-1", blobKey: "b1" }]), F("F-2", [{ id: "y", kind: "photo", name: "n", fromLibraryId: "LP-3" }], { deletedAt: 9 })];

check("libraryFor keeps one entity, hides removed photos and sorts newest first", libraryFor(lib, "FAOR").map((p) => p.id).join() === "LP-2,LP-3,LP-1");
check("usedBy is derived from live findings only (a deleted finding frees the photo)", usedBy("LP-1", findings).join() === "F-1" && usedBy("LP-3", findings).length === 0);
const mine = libraryFor(lib, "FAOR");
check("filter by discipline and by system", filterLibrary(mine, { discipline: "Civil" }, findings).length === 2 && filterLibrary(mine, { system: "Drainage" }, findings).map((p) => p.id).join() === "LP-2");
check("the 'not yet sorted' filter finds photos with no discipline", filterLibrary(mine, { discipline: UNSORTED }, findings).map((p) => p.id).join() === "LP-3");
check("unused / used status filters follow the findings", filterLibrary(mine, { status: "unused" }, findings).length === 2 && filterLibrary(mine, { status: "used" }, findings).map((p) => p.id).join() === "LP-1");
check("search reads caption, place, system and discipline", filterLibrary(mine, { query: "pothole" }, findings).length === 1 && filterLibrary(mine, { query: "drain" }, findings).length === 1);
check("suggestFor puts the finding's own discipline and system first, then unused, then newest", suggestFor(mine, findings, "Civil", "Roads")[0].id === "LP-1" && suggestFor(mine, findings, "Civil", null)[0].id === "LP-2");
check("a stored file is held while the library or another attachment still points at it", blobHeldElsewhere("b1", lib, []) && blobHeldElsewhere("zz", [], [F("F", [{ id: "q", blobKey: "zz" }])]) && !blobHeldElsewhere("zz", [], [F("F", [{ id: "q", blobKey: "zz" }])], "q") && !blobHeldElsewhere(undefined, lib, findings));

const store = src("lib", "store.ts");
check("the store keeps photoLibrary in the persisted state without bumping the migration version", /partialize[\s\S]{0,1200}photoLibrary/.test(store) && /version: 45/.test(store));
check("a new library photo starts with no discipline or system required and is stamped with entity, visit and auditor", /addLibraryPhoto: \(m, ctx\)/.test(store) && /discipline: ctx\?\.discipline \?\? ""/.test(store) && /originVisit: s\.visit/.test(store));
check("removing a library photo is a soft delete that can be undone", /deletedAt: Date\.now\(\), deletedBy: s\.auditor/.test(store) && /restoreLibraryPhoto: \(id\)/.test(store));
check("attaching to a finding skips a photo already attached, mints a fresh reference and records where it came from", /a\.fromLibraryId === pid/.test(store) && /fromLibraryId: pid/.test(store) && /ref: _r/.test(store));
check("deleting a finding photo never frees a file the library or another record still holds", /blobHeldElsewhere\(/.test(store));

const page = src("app", "(app)", "photos", "page.tsx");
check("the Photo library screen takes or uploads photos and tags them with an optional discipline and system", /Take photo/.test(page) && /label="Upload"/.test(page) && /choose later/.test(page) && /addLibraryPhoto\(m, \{ discipline: newDiscipline, system: newSystem \}\)/.test(page));
check("the screen filters, edits caption/place/discipline/system, raises a finding from a photo and can undo a removal", /Filter by discipline/.test(page) && /Search the photo library/.test(page) && /aria-label="Caption"/.test(page) && /carryLibraryPhotosToRaiseForm\(\[p\.id\]\)/.test(page) && /restoreLibraryPhoto\(undo\)/.test(page));
const shell = src("components", "AppShell.tsx");
check("Photo library is in the More menu with its own heading", /"\/photos": "Photo library"/.test(shell) && /router\.push\("\/photos"\)/.test(shell));
const raise = src("components", "RaiseFindingSheet.tsx");
check("Raise a finding offers the library alongside take photo and upload, and saves library photos by reference", /From photo library/.test(raise) && /attachLibraryPhotos\(/.test(raise) && /PhotoLibraryPicker/.test(raise));
const add = src("components", "AddSheet.tsx");
check("the Add sheet can keep a photo in the library instead of raising anything", /id="add-library"/.test(add) && /Just keep the photo/.test(add) && (add.match(/onCaptured=\{handleKeep\}/g) ?? []).length === 2);
check("the picker is multi-select and leads with photos matching the finding's discipline and system", /suggestFor\(/.test(src("components", "PhotoLibraryPicker.tsx")));

console.log(failures === 0 ? "\nPHOTO LIBRARY OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
