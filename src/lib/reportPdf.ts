/** Builds a real PDF file from the on-screen report and saves it, so
 *  "Download PDF" downloads instead of opening the print dialog.
 *
 *  The report is drawn to a canvas and placed on A4 PORTRAIT pages. Because the
 *  file is built from an image of the page rather than by the browser's print
 *  engine, the print rules in the report's own CSS do not apply here, so this
 *  file does the same jobs itself (Sarel, 27 Nov 2026):
 *
 *    - page breaks fall only between "units": a table row, a finding with its
 *      photographs, a card, a heading kept with what follows it. Never through
 *      one;
 *    - a table that continues onto the next page repeats its header row at the
 *      top of that page;
 *    - no stranded rows: a break is not allowed directly after a table's first
 *      row (header + one row at the foot of a page) or directly before its last
 *      row (one row alone at the top of the next);
 *    - a running header (pages 2 onward) and a footer on every page with the
 *      generation time, the audit-report note and "Page X of Y".
 *
 *  The text in the PDF is an image, not selectable; Print -> Save as PDF keeps
 *  selectable text and uses the report's @page rules instead. */

export interface ReportPdfMeta {
  /** Running header, pages 2 onward, e.g. "TPJV · ACSA Asset Assurance Audit · O.R. Tambo International Airport · Civil · R03". */
  header?: string;
  /** Added to the footer after the status line, e.g. " · Build 2c903dd". */
  footerSuffix?: string;
}

/** A place a page may end, and what a following page needs repeated above it. */
interface Candidate {
  y: number;
  /** The table this break falls inside, so its header can be repeated. */
  table: number | null;
}

export async function downloadReportPdf(root: HTMLElement, filename: string, meta: ReportPdfMeta = {}): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);

  const rootTop = root.getBoundingClientRect().top;
  const widthPx = root.scrollWidth;
  const heightPx = root.scrollHeight;
  const rel = (el: Element, edge: "top" | "bottom") => el.getBoundingClientRect()[edge] - rootTop;

  /* ---- tables: header rect, and the rows inside, in order ---- */
  const tables = Array.from(root.querySelectorAll<HTMLTableElement>("table"));
  const tableInfo = tables.map((t) => {
    const head = t.querySelector("thead");
    const rows = Array.from(t.querySelectorAll<HTMLTableRowElement>("tbody > tr"));
    // A "unit" is a row that is not a continuation of the row above it
    // (a finding's photograph row is kept with the finding row).
    const units: HTMLTableRowElement[] = rows.filter((_, i) => !rows[i - 1]?.hasAttribute("data-keepnext"));
    return {
      top: rel(t, "top"),
      bottom: rel(t, "bottom"),
      headTop: head ? rel(head, "top") : 0,
      headBottom: head ? rel(head, "bottom") : 0,
      unitBottoms: units.map((u) => {
        const group = u.hasAttribute("data-keepnext") ? u.nextElementSibling : null;
        return rel(group ?? u, "bottom");
      }),
    };
  });

  /* ---- where a page may end ---- */
  const cands: Candidate[] = [];
  const add = (y: number, table: number | null) => {
    if (y > 0) cands.push({ y, table });
  };
  tableInfo.forEach((t, i) => {
    const n = t.unitBottoms.length;
    t.unitBottoms.forEach((y, k) => {
      const isLast = k === n - 1;
      // No break after the first unit (header + one row) or before the last (one row alone).
      if (n >= 3 && (k === 0 || k === n - 2)) return;
      if (n === 2 && k === 0) return;
      add(y, isLast ? null : i);
    });
  });
  root.querySelectorAll<HTMLElement>(".rr-card, .report-card").forEach((el) => {
    if (el.closest("table")) return;
    add(rel(el, "bottom"), null);
  });
  root.querySelectorAll<HTMLElement>("h2").forEach((el) => add(rel(el, "top") - 8, null));
  // Blocks of plain text (the footer note, paragraphs) may end a page too.
  root.querySelectorAll<HTMLElement>("p").forEach((el) => {
    if (!el.closest("table")) add(rel(el, "bottom"), null);
  });
  cands.sort((a, b) => a.y - b.y);
  /* Sections that must open a fresh page (the photographic annexure). */
  const forced = Array.from(root.querySelectorAll<HTMLElement>(".rr-annexure, .rr-newpage"))
    .map((el) => rel(el, "top"))
    .filter((y) => y > 0)
    .sort((a, b) => a - b);

  const SCALE = 2;
  /* A browser cannot draw a canvas taller than about 32,000 px: past that it
     hands back a BLANK one, and every page of the PDF came out black (the 46-page
     Electrical report, 6 Dec 2026). So the report is drawn in strips of at most
     STRIP css px (24,000 px at scale 2), one at a time, and each page is cut
     from whichever strip(s) it falls in. */
  const STRIP = 12000;
  /* html2canvas's x and y are offsets FROM THE TOP-LEFT OF THE ELEMENT, not
     page coordinates. #384 passed the element's page position as well, so in the
     app (sidebar to the left, toolbar above) every strip was cut that far to the
     right and down: the Electrical PDF came out as the right-hand edge of the
     table, starting mid-report (7 Dec 2026). A bare test page with the report at
     0,0 could not show it. */
  const common = {
    scale: SCALE,
    backgroundColor: "#FFFFFF",
    useCORS: true,
    logging: false,
    windowWidth: widthPx,
    windowHeight: Math.min(heightPx, STRIP),
    ignoreElements: (el: Element) => el.hasAttribute("data-html2canvas-ignore"),
  };
  let cached: { k: number; canvas: HTMLCanvasElement } | null = null;
  const strip = async (k: number): Promise<HTMLCanvasElement> => {
    if (cached && cached.k === k) return cached.canvas;
    const y0 = k * STRIP;
    const h = Math.min(STRIP, heightPx - y0);
    const c = await html2canvas(root, {
      ...common,
      x: 0,
      y: y0,
      width: widthPx,
      height: h,
    });
    cached = { k, canvas: c };
    return c;
  };
  /** Pixels [from, to) of the report, as a JPEG data URL, joined across strips. */
  const cropJpeg = async (from: number, to: number): Promise<string> => {
    const sh = Math.max(1, Math.round((to - from) * SCALE));
    const part = document.createElement("canvas");
    part.width = Math.round(widthPx * SCALE);
    part.height = sh;
    const ctx = part.getContext("2d")!;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, part.width, part.height);
    for (let k = Math.floor(from / STRIP); k * STRIP < to && k * STRIP < heightPx; k++) {
      const c = await strip(k);
      const segFrom = Math.max(from, k * STRIP);
      const segTo = Math.min(to, k * STRIP + c.height / SCALE);
      if (segTo <= segFrom) continue;
      const sy = Math.round((segFrom - k * STRIP) * SCALE);
      const dh = Math.max(1, Math.round((segTo - segFrom) * SCALE));
      const dy = Math.round((segFrom - from) * SCALE);
      ctx.drawImage(c, 0, sy, c.width, dh, 0, dy, part.width, dh);
    }
    return part.toDataURL("image/jpeg", 0.92);
  };

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const MX = 12; // left/right margin
  const MT = 15; // top margin (room for the running header on pages 2+)
  const MB = 15; // bottom margin (room for the footer)
  const mmPerPx = (pageW - 2 * MX) / widthPx;
  const usablePx = (pageH - MT - MB) / mmPerPx;

  /** The table (if any) a position falls inside the BODY of, for header repeat. */
  const tableAt = (y: number) => tableInfo.findIndex((t) => y > t.headBottom + 1 && y < t.bottom - 1 && t.headBottom > 0);

  interface Slice {
    y0: number;
    y1: number;
    /** header band to draw above this slice, in px of the source */
    head: [number, number] | null;
  }
  const slices: Slice[] = [];
  let start = 0;
  while (start < heightPx - 1) {
    const ti = slices.length > 0 ? tableAt(start + 1) : -1;
    const head: [number, number] | null = ti >= 0 ? [tableInfo[ti].headTop, tableInfo[ti].headBottom] : null;
    const headPx = head ? head[1] - head[0] : 0;
    const room = usablePx - headPx;
    let end = Math.min(start + room, heightPx);
    const force = forced.find((y) => y > start + 1 && y <= end);
    if (force !== undefined) end = force;
    else if (end < heightPx) {
      const fit = cands.filter((c) => c.y > start + room * 0.3 && c.y <= end);
      if (fit.length) end = fit[fit.length - 1].y;
    }
    if (end <= start + 1) end = Math.min(start + room, heightPx); // a unit taller than a page: cut it
    slices.push({ y0: start, y1: end, head });
    start = end;
  }

  /* ---- full-size photographs ----
     The page above is drawn to a picture at 2x, which shrinks a 1600 px
     photograph to roughly 700 px and then re-compresses it (Sarel, 11 Dec 2026:
     "the quality of the photos in the pdf report is not good enough"). Each
     annexure photograph is flagged, and its ORIGINAL bytes are laid over its
     spot on the page, so the PDF keeps the full image. A photograph cut by a
     page break stays as the picture. */
  interface Photo { src: string; left: number; top: number; w: number; h: number }
  const photos: Photo[] = [];
  const rootLeft = root.getBoundingClientRect().left;
  root.querySelectorAll<HTMLImageElement>("img[data-pdf-photo]").forEach((img) => {
    if (!img.complete || !img.naturalWidth) return;
    const r = img.getBoundingClientRect();
    /* object-fit: contain — the picture sits centred inside its box. */
    const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    photos.push({
      src: img.currentSrc || img.src,
      left: r.left - rootLeft + (r.width - w) / 2,
      top: r.top - rootTop + (r.height - h) / 2,
      w,
      h,
    });
  });
  const jpegCache = new Map<string, string | null>();
  const originalJpeg = async (src: string): Promise<string | null> => {
    if (jpegCache.has(src)) return jpegCache.get(src) ?? null;
    let out: string | null = null;
    try {
      const blob = await (await fetch(src)).blob();
      if (blob.type === "image/jpeg") {
        out = await new Promise<string>((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result));
          fr.onerror = () => rej(fr.error);
          fr.readAsDataURL(blob);
        });
      } else {
        const bmp = await createImageBitmap(blob);
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        const cx = c.getContext("2d")!;
        cx.fillStyle = "#FFFFFF";
        cx.fillRect(0, 0, c.width, c.height);
        cx.drawImage(bmp, 0, 0);
        out = c.toDataURL("image/jpeg", 0.95);
      }
    } catch {
      out = null; // keep the picture of the page
    }
    jpegCache.set(src, out);
    return out;
  };

  const stamp = new Date().toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  for (let i = 0; i < slices.length; i++) {
    const { y0, y1, head } = slices[i];
    if (i > 0) pdf.addPage();
    let yMm = i === 0 ? MX : MT;
    if (head) {
      const h = (head[1] - head[0]) * mmPerPx;
      pdf.addImage(await cropJpeg(head[0], head[1]), "JPEG", MX, yMm, pageW - 2 * MX, h);
      yMm += h;
    }
    pdf.addImage(await cropJpeg(y0, y1), "JPEG", MX, yMm, pageW - 2 * MX, (y1 - y0) * mmPerPx);
    for (const ph of photos) {
      if (ph.top < y0 - 1 || ph.top + ph.h > y1 + 1) continue;
      const data = await originalJpeg(ph.src);
      if (!data) continue;
      try {
        pdf.addImage(data, "JPEG", MX + ph.left * mmPerPx, yMm + (ph.top - y0) * mmPerPx, ph.w * mmPerPx, ph.h * mmPerPx);
      } catch {
        /* a photograph jsPDF cannot read keeps the page picture of it */
      }
    }

    pdf.setFontSize(7.5);
    pdf.setTextColor(110);
    if (i > 0 && meta.header) pdf.text(meta.header, MX, 9);
    pdf.text(`Generated ${stamp} · Audit report, updated as the audit progresses${meta.footerSuffix ?? ""}`, MX, pageH - 7);
    pdf.text(`Page ${i + 1} of ${slices.length}`, pageW - MX, pageH - 7, { align: "right" });
  }
  pdf.save(filename);
}
