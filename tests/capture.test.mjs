import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Capture must be real.
 *
 *  Until this suite existed, "Voice note" flipped a boolean and then wrote
 *  `a?.IO[0]?.finding` — the first issue option from the Answer Library — into
 *  the auditor's observation as though it had been dictated on site, with a
 *  fixed `durationSec: 14`. "Photo" wrote a filename and no image. Field mode
 *  did the same with "Dictated on site." and a generated colour swatch.
 *
 *  Nothing about that was visible on screen: the pill said "voice 0:14", the
 *  observation read like an observation, and the export counted an attachment.
 *  It would have reached an ACSA report as evidence of something nobody
 *  recorded.
 *
 *  This suite reads the source rather than running it, the same way
 *  risk-matrix.test.mjs does — the fabrication was in what the code *said*, so
 *  that is what is asserted on. It is a regression guard first and a unit test
 *  second: its whole purpose is that a future edit cannot quietly put a
 *  plausible-looking string back where a recording belongs. */

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (...p) => fs.readFileSync(path.join(here, "..", "src", ...p), "utf8");

const media = src("lib", "media.ts");
const capture = src("components", "Capture.tsx");
const checkDetail = src("components", "CheckDetail.tsx");
/* build prompt 7 (22 Nov 2026): /field is now a redirect; its capture
   controls moved to walk/page.tsx unchanged. */
const field = src("app", "(app)", "walk", "page.tsx");
const store = src("lib", "store.ts");
const types = src("lib", "types.ts");
/* build prompt 8 (22 Nov 2026): /raise is now a redirect; its large
   camera/gallery/voice capture trio moved to RaiseFindingSheet.tsx, the
   one place every screen's own "+" now raises an issue from — see that
   component's own comment on the move. */
const raise = src("components", "RaiseFindingSheet.tsx");

/* The UI surfaces where an auditor captures evidence. Library code is excluded
   deliberately: media.ts is allowed to name a duration, because it measures
   one. */
const uiSurfaces = [
  ["CheckDetail.tsx", checkDetail],
  ["walk/page.tsx", field],
];

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? `  [${detail}]` : ""}`);
  }
};

/* ------------------------------------------- Part 1: the fabrication is gone */

for (const [name, text] of uiSurfaces) {
  check(
    `${name} does not hardcode a recording duration`,
    !/durationSec:\s*\d/.test(text),
    "a duration must be measured by the recorder, never written as a literal"
  );

  check(
    `${name} does not write a transcript it did not hear`,
    !/transcript:\s*["'`]/.test(text) && !/transcript:\s*a\?\.IO/.test(text),
    "a transcript comes from the dictation engine or the auditor's keyboard"
  );

  check(
    `${name} does not splice a [voice] tag into the observation`,
    !/\[voice\]/.test(text),
    "the recording is evidence beside the observation, not text inside it"
  );

  check(
    `${name} has no hardcoded site photo filename`,
    !/KSIA-P/.test(text),
    "photo names must come from the file or the current entity, not a literal"
  );
}

check(
  "field mode no longer generates fake photographs",
  !/swatch\s*\(/.test(field) && !/data:image\/svg\+xml/.test(field),
  "the colour-swatch placeholder stood in for a camera"
);

/* ------------------------------------------------ Part 2: capture is genuine */

check(
  "media.ts opens a real microphone",
  /navigator\.mediaDevices\??\.?getUserMedia/.test(media),
  "getUserMedia is the only way to reach a microphone"
);

check(
  "media.ts records through MediaRecorder",
  /new MediaRecorder\(/.test(media),
  ""
);

check(
  "the recorder measures elapsed time rather than assuming it",
  /Date\.now\(\)\s*-\s*startedAtRef\.current/.test(media),
  "duration must be derived from the clock"
);

check(
  "the microphone stream is released when recording stops",
  /getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\)/.test(media),
  "a stream left open keeps the tablet's mic indicator lit"
);

check(
  "recording capability is detected, not assumed",
  /export function supportsRecording/.test(media) &&
    /MediaRecorder\.isTypeSupported/.test(media),
  "iPadOS writes audio/mp4 where Chrome writes audio/webm"
);

check(
  "both capture surfaces use the shared real controls",
  uiSurfaces.every(([, t]) => /VoiceNoteButton/.test(t) && /PhotoButton/.test(t)),
  "a second implementation is how the first one drifted"
);

check(
  "the photo control opens the camera on a tablet",
  /capture="environment"/.test(capture) && /accept="image\/\*"/.test(capture),
  ""
);

/* ----------------------------- Part 2b: a photo from the gallery, not just the camera */

/* Sarel, on Raise a finding: "upload a photo, because it might be that
   there's some photos already on the phone... the easiest way will be then
   just to select a photo from my gallery." `capture="environment"` sends a
   phone straight to its camera with no way back to an existing photo — this
   guards that the gallery path is a real second `<input>` with no `capture`
   attribute at all, not the camera input relabelled. */
check(
  "PhotoButton supports a library/gallery picker as well as the camera",
  /fromLibrary\??:\s*boolean/.test(capture),
  "without this prop there is only ever one picker, and it is the camera"
);

check(
  "the gallery picker's own <input> has no capture attribute",
  (() => {
    const i = capture.indexOf("fromLibrary ? (");
    if (i === -1) return false;
    const branch = capture.slice(i, capture.indexOf(") : ("));
    return /accept="image\/\*"/.test(branch) && !/capture=/.test(branch);
  })(),
  "a capture attribute on this branch would send the gallery button to the camera too"
);

check(
  "both the camera and gallery inputs share one onChange handler",
  (() => {
    const matches = capture.match(/onChange=\{handlePhotoFiles\}/g);
    return !!matches && matches.length === 2;
  })(),
  "two separate handlers is how the camera and gallery paths would drift apart"
);

check(
  "Raise a finding (RaiseFindingSheet, every screen's own '+') renders the gallery picker alongside the camera button, not instead of it",
  /<PhotoButton\s*\n\s*large\s*\n\s*primary/.test(raise) &&
    /<PhotoButton\s*\n\s*large\s*\n\s*fromLibrary/.test(raise),
  "Sarel asked to add the option, not replace the camera button"
);

/* ----------------------------- Part 2c: saving a photo onto the device itself */

/* Sarel: "where is the photo saved... are those photos stored locally on the
   phone as well?" They weren't — only in this browser's own private storage.
   A web page cannot write a file into the OS Photos app silently, so Save
   hands the photo to the OS's own share sheet instead, whose "Save
   Image"/"Save to Photos" target is the one explicit way a photo reaches the
   gallery. This guards that the real mechanism is there, not a button that
   does nothing. */
check(
  "PhotoRow offers a Save-to-device action",
  /async function saveToDevice\(\)/.test(capture) && /title="Save a copy of this photograph to your device"/.test(capture),
  "without this there is no way off the app's own private storage at all"
);

check(
  "saving tries the OS share sheet first, which is what can actually reach the gallery",
  (() => {
    const i = capture.indexOf("async function saveToDevice()");
    if (i === -1) return false;
    const body = capture.slice(i, capture.indexOf("return (", i));
    return /nav\.canShare\?\.\(\{ files: \[file\] \}\) && nav\.share/.test(body) && /await nav\.share\(/.test(body);
  })(),
  "a share-sheet target is what gives 'Save Image'/'Save to Photos' on both iOS and Android"
);

check(
  "the real photo is shared, via fullPhotoBlob — not a thumbnail, not a placeholder",
  (() => {
    const i = capture.indexOf("async function saveToDevice()");
    const body = capture.slice(i, capture.indexOf("return (", i));
    return /const blob = await fullPhotoBlob\(a, entityCode, visitId\);/.test(body);
  })(),
  "fullPhotoBlob also resolves a photo this device never itself captured"
);

check(
  "a browser with no Share API falls back to a real download, not a dead button",
  (() => {
    const i = capture.indexOf("async function saveToDevice()");
    const body = capture.slice(i, capture.indexOf("return (", i));
    return /URL\.createObjectURL\(blob\)/.test(body) && /link\.download = filename;/.test(body) && /link\.click\(\);/.test(body);
  })(),
  "most desktop browsers have no navigator.share at all"
);

check(
  "cancelling the share sheet is not reported as a failure",
  (() => {
    const i = capture.indexOf("async function saveToDevice()");
    const body = capture.slice(i, capture.indexOf("return (", i));
    return /e\.name === "AbortError"\) return;/.test(body);
  })(),
  "AbortError is exactly what navigator.share rejects with when the user closes the sheet"
);

check(
  "Save appears on every photo, not gated behind the Describe/Move/Remove callbacks a screen may omit",
  /\{!dead && \(\s*<button\s*\n\s*type="button"\s*\n\s*onClick=\{saveToDevice\}/.test(capture),
  "a photo with no onUpdate/onMove/onRemove still needs somewhere off the device"
);

/* ------------------------------------ Part 3: an empty transcript stays empty */

/* The guard is that nothing stands in for silence. The expression grew a
   condition when dictation became opt-in (tests/voice.test.mjs owns that
   change); what must not come back is a fallback that puts SOMETHING in the
   field when the engine heard nothing. */
check(
  "an absent transcript is left undefined rather than filled",
  /transcript: \(dictationOn && transcriptRef\.current\.trim\(\)\) \|\| undefined,/.test(capture),
  "an empty transcript is a correct answer"
);

check(
  "the fallback for an empty transcript is undefined and nothing else",
  !/dict\.transcript[^\n]*\|\|\s*["'`]/.test(capture),
  "|| \"\" or || a placeholder would put words in the auditor's mouth"
);

check(
  "dictation failure does not take the recording down with it",
  /onerror = \(\) => setListening\(false\)/.test(media),
  "the audio is the evidence; the text is the convenience"
);

check(
  "an unavailable microphone is reported, not silently ignored",
  /Microphone permission denied/.test(media) && /NotAllowedError/.test(media),
  ""
);

/* ---------------------------------------- Part 4: blobs stay out of the store */

check(
  "the media store is keyed separately from the persisted audit",
  /const MEDIA_PREFIX = "squawk-media\//.test(media),
  ""
);

check(
  "the persisted store key is unchanged",
  /name: "acsa-assurance-v1"/.test(store),
  "renaming it orphans every in-flight capture on a tablet"
);

check(
  "an attachment carries a blob key, not the bytes",
  /blobKey\?: string/.test(types),
  "base64 in the store rewrites megabytes per keystroke"
);

check(
  "no UI surface writes inline dataUrl bytes",
  uiSurfaces.every(([, t]) => !/dataUrl:\s*/.test(t)),
  "dataUrl is legacy — read for old records, never written"
);

check(
  "object URLs are revoked",
  /URL\.revokeObjectURL/.test(media),
  "a megabyte leaks per photograph viewed otherwise"
);

/* --------------------------------- Part 5: pre-recording records are honest */

check(
  "the store is at or past v4 and still runs the v4 migration",
  (() => {
    const m = store.match(/version: (\d+)/);
    return !!m && Number(m[1]) >= 4 && /if \(from < 4\)/.test(store);
  })(),
  "later versions may be added, but the v4 branch is what marks fabricated attachments"
);

check(
  "records made before capture worked are marked unavailable, not deleted",
  /unavailable: !a\.blobKey && !a\.dataUrl/.test(store) &&
    /unavailable\?: boolean/.test(types),
  "deleting them would shrink a count an auditor may already have reported"
);

check(
  "the UI says so on screen",
  /no audio stored — recorded before capture worked/.test(capture),
  ""
);

/* --------------------------- Part 6: evidence files, any format, never lost */

/* Sarel: "add an option to add multiple evidence files all general formats."
 *  The same discipline as Parts 1-5 applies to a third kind — nothing
 *  fabricated, nothing silently dropped, the file picked is the file stored. */

check(
  "the file control accepts general formats, not just images",
  /export function FileButton/.test(capture) &&
    (() => {
      const body = capture.slice(capture.indexOf("export function FileButton"));
      const input = body.slice(0, body.indexOf("</>"));
      return !/accept="image\/\*"/.test(input) && !/capture="environment"/.test(input);
    })(),
  "a picker restricted to images cannot take a PDF or a spreadsheet"
);

check(
  "a file attachment carries the file's real size and type, not a placeholder",
  /bytes: file\.size/.test(capture) && /mimeType: file\.type \|\| "application\/octet-stream"/.test(capture),
  "a made-up size or type is the same fabrication Part 1 exists to catch"
);

check(
  "both capture surfaces route file attachments through the shared control",
  /FileButton/.test(checkDetail),
  "a second implementation is how the first one drifted, same as Part 2"
);

check(
  "the attachment type actually allows the file kind",
  /kind: "photo" \| "voice" \| "file"/.test(types),
  "widening CapturedMedia without widening Attachment leaves file attachments unrepresentable in the persisted record"
);

check(
  "AttachmentStrip renders file attachments instead of silently dropping them",
  /const files = attachments\.filter\(\(a\) => a\.kind === "file"\)/.test(capture) &&
    /files\.map\(\(a\) => \(/.test(capture),
  "a kind the strip never filters for is a kind that vanishes from the screen after it is stored"
);

check(
  "a file attachment can carry its own typed description, same as a photo's caption",
  /function FileRow\(\{[\s\S]{0,200}onUpdate,/.test(capture) &&
    /onChange=\{\(e\) => onUpdate\(\{ caption: e\.target\.value \}\)\}/.test(capture),
  'Sarel: "when uploading evidence allow to add a description for each file" — a plain file never had anywhere to say what it was before this'
);
check(
  "AttachmentStrip wires that update through to FileRow, same as it already does for PhotoRow",
  /<FileRow[\s\S]{0,150}onUpdate=\{onUpdate \? \(patch\) => onUpdate\(a\.id, patch\) : undefined\}/.test(capture)
);

check(
  "the drawer's LargePhoto loads full-size only while near the screen (30 photos decoded at once crashed the tab)",
  /IntersectionObserver[\s\S]{0,400}useRecordImage\(a, entityCode, visitId, near\)/.test(capture)
);
check(
  "useRecordImage loads no full-size image when disabled, and does not claim 'preview only' then",
  /enabled \? \(local \?\? remote\) : null/.test(src("lib","recordimage.ts")) &&
    /thumbOnly: enabled &&/.test(src("lib","recordimage.ts"))
);

/* ------------------------------------------------------------------ result */

console.log(
  failures === 0
    ? "\nCAPTURE OK"
    : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`
);
process.exit(failures === 0 ? 0 : 1);
