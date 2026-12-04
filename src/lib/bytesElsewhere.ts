/** PHOTOGRAPHS AND SIGNATURES WHOSE FILE IS ON ANOTHER DEVICE (Sarel, 4 Dec 2026:
 *  "5 failed" and "1 failed" in the header, every time).
 *
 *  The upload queue is derived from the records: anything with a blobKey and no
 *  cloudUrl is "outstanding". A record can reach a device without its file (it
 *  comes in through the team record with its thumbnail while the full image is
 *  still on the phone that took it). That device can never upload it, so it sat
 *  in the queue and showed as FAILED for ever, and tapping the chip retried an
 *  upload with nothing to send.
 *
 *  Now, the first time an upload finds no file here, THIS device remembers the
 *  blobKey and stops counting it. It is held per device, in local storage, and
 *  deliberately NOT written onto the record: the record syncs, and the device
 *  that does hold the file must still upload it. Nothing is deleted. */

const KEY = "squawk-bytes-elsewhere";

/** Thrown when the file for a queued photograph or signature is not on this device. */
export class BytesNotHereError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BytesNotHereError";
  }
}

function read(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function isElsewhere(blobKey: string | undefined): boolean {
  return !!blobKey && read().includes(blobKey);
}

export function markElsewhere(blobKey: string | undefined): void {
  if (!blobKey) return;
  try {
    const cur = read();
    if (!cur.includes(blobKey)) localStorage.setItem(KEY, JSON.stringify([...cur, blobKey]));
  } catch {
    /* best effort: the worst case is the chip shows again */
  }
}
