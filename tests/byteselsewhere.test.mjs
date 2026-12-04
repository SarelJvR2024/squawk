/* A PHOTO OR SIGNATURE WHOSE FILE IS ON ANOTHER DEVICE STOPS SHOWING AS FAILED
 * (Sarel, 4 Dec 2026: "5 failed" / "1 failed" in the header). Run:
 * node --import ./tests/alias.mjs --experimental-transform-types tests/byteselsewhere.test.mjs */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k) };
const { BytesNotHereError, isElsewhere, markElsewhere } = await import("../src/lib/bytesElsewhere.ts");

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

check("a file is not 'elsewhere' until an upload has found it missing", !isElsewhere("photo-a"));
markElsewhere("photo-a");
markElsewhere("photo-a");
check("marking it once is remembered, and twice does not repeat it", isElsewhere("photo-a") && JSON.parse(mem.get("squawk-bytes-elsewhere")).length === 1);
check("another file is unaffected", !isElsewhere("photo-b") && !isElsewhere(undefined));
check("the error is its own type but still an Error with the same words", new BytesNotHereError("x") instanceof Error && new BytesNotHereError("x").message === "x");

const photos = src("lib", "sync.ts");
const sigs = src("lib", "signatureSync.ts");
check("a photograph with no file here is thrown as BytesNotHereError, remembered, and its error cleared — and a real network failure still shows as failed", /throw new BytesNotHereError\("The image is no longer stored/.test(photos) && /markElsewhere\(a\.blobKey\);\s*write\(\{ cloudError: undefined \}\)/.test(photos) && /write\(\{ cloudError: e instanceof Error \? e\.message : "The upload failed\." \}\)/.test(photos));
check("the queue skips a photograph whose file is elsewhere", /!a\.cloudUrl && !isElsewhere\(a\.blobKey\)/.test(photos));
check("signatures do the same", /throw new BytesNotHereError\("The signature is no longer stored/.test(sigs) && /markElsewhere\(o\.s\.blobKey\)/.test(sigs) && /!s\.cloudUrl && !isElsewhere\(s\.blobKey\)/.test(sigs));
check("it is held per device in local storage and never written onto the record, so the device that has the file still uploads it", !/isElsewhere|markElsewhere/.test(src("lib", "store.ts")) && /localStorage/.test(src("lib", "bytesElsewhere.ts")));

console.log(failures === 0 ? "\nBYTES ELSEWHERE OK" : `\n${failures} FAILURE${failures > 1 ? "S" : ""}`);
process.exit(failures === 0 ? 0 : 1);
