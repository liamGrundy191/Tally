// Test scans: PDFs whose pages are blank printed slips, with their corner markers, as a
// sheet-fed scanner gives them. Made from the real ticket template, so no real scan is stored.
import { renderTicketPdf } from '@tally/shared/ticket-pdf';
import { PDFDocument, rgb } from 'pdf-lib';

const MM = 72 / 25.4;
const SLIP = { width: 157.5 * MM, height: 74.25 * MM };
const MARGIN = 8 * MM; // white scanner margin around the slip
let template: Uint8Array | undefined;

/** A PDF of `pages` printed sheets, four slips on each, as scanned uncut (D71). */
export async function sheetsPdf(pages: number, title: string) {
  template ??= await renderTicketPdf();
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const [sheet] = await doc.embedPdf(template, [0]);
  for (let i = 0; i < pages; i++) {
    doc.addPage([sheet!.width, sheet!.height]).drawPage(sheet!);
  }
  return doc.save();
}

/** A PDF of `pages` slips. `title` makes each file's bytes different, so it is not a duplicate. */
export async function slipsPdf(pages: number, title: string) {
  template ??= await renderTicketPdf();
  const source = (await PDFDocument.load(template)).getPage(0);
  const top = source.getHeight();
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const slip = await doc.embedPage(source, {
    left: 0,
    right: SLIP.width,
    top,
    bottom: top - SLIP.height,
  });
  for (let i = 0; i < pages; i++) {
    doc
      .addPage([SLIP.width + 2 * MARGIN, SLIP.height + 2 * MARGIN])
      .drawPage(slip, { x: MARGIN, y: MARGIN });
  }
  return doc.save();
}

/** The same PDF with another kind of ticket added as its last page: ruled lines, no markers (D76). */
export async function withOtherTicket(pdf: Uint8Array) {
  const doc = await PDFDocument.load(pdf);
  const page = doc.addPage([210 * MM, 297 * MM]);
  page.drawRectangle({
    x: 20 * MM,
    y: 120 * MM,
    width: 170 * MM,
    height: 160 * MM,
    borderWidth: 1,
    borderColor: rgb(0.2, 0.5, 0.7), // an outline only: no fill
  });
  for (let i = 0; i < 12; i++) {
    const y = (130 + i * 12) * MM;
    page.drawLine({ start: { x: 20 * MM, y }, end: { x: 190 * MM, y }, thickness: 0.8 });
  }
  page.drawText('EMPLOYEE NO.  10:00  00:20', { x: 30 * MM, y: 265 * MM, size: 14 });
  return doc.save();
}

/** A PDF of one A4 page with a slip at the top and another kind of ticket below it (D77). */
export async function mixedPagePdf(_pages: number, title: string) {
  const slip = (await PDFDocument.load(await slipsPdf(1, title))).getPage(0);
  const withOther = await PDFDocument.load(await withOtherTicket(await slipsPdf(1, title)));
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const top = await doc.embedPage(slip);
  const below = await doc.embedPage(withOther.getPage(1), {
    left: 0,
    right: 210 * MM,
    top: 280 * MM,
    bottom: 120 * MM,
  });
  const page = doc.addPage([210 * MM, 297 * MM]);
  page.drawPage(top, { x: 10 * MM, y: 297 * MM - 10 * MM - top.height });
  page.drawPage(below, { x: 0, y: 10 * MM });
  return doc.save();
}
