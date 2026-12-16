// Several slips on one scanned page (D71): each slip comes out as its own image, a slip that lost
// a corner marker is still cut out (and flagged later), and ink left outside the slips found is
// never dropped. Pages are built from the blank ticket PDF, so no real scans are stored.
import sharp, { type OverlayOptions } from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderTicketPdf } from '../templates/pdf.ts';
import { MARKER_CENTRES_MM, MARKER_MM, SLIP_MM, TEMPLATE_V1 } from '../templates/v1.ts';
import { type SplitPage, pdfToImages, prepareTicket, splitSlips } from './index.ts';

const DPI = 200;
const px = (mm: number) => Math.round((mm / 25.4) * DPI);
const A4 = { width: px(210), height: px(297) };
let printed: Buffer; // a printed sheet: four slips, as it comes from the printer
let slip: Buffer; // one blank slip, cut out exactly

/** The flags each image of a split page gets when it is read, as the reader reads it. */
const flagsOf = async ({ images, check }: SplitPage) =>
  Promise.all(
    images.map(async (i) =>
      (await prepareTicket(i, TEMPLATE_V1, { crops: false, markers: !check })).flags.map(
        (f) => f.code,
      ),
    ),
  );

/** White squares over the given corner markers, as a hand-cut or covered corner. */
const withoutMarkers = (corners: (keyof typeof MARKER_CENTRES_MM)[]) =>
  sharp(slip)
    .composite(
      corners.map((c) => ({
        input: { create: { width: px(10), height: px(10), channels: 3, background: '#ffffff' } },
        left: px(MARKER_CENTRES_MM[c].x - 5),
        top: px(MARKER_CENTRES_MM[c].y - 5),
      })),
    )
    .png()
    .toBuffer();

/** Handwriting stand-in: thick strokes across the fields, enough ink to need reading. */
const written = async (b: Buffer) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px(SLIP_MM.width)}" height="${px(SLIP_MM.height)}">
    <text x="${px(40)}" y="${px(30)}" font-size="${px(9)}" font-family="sans-serif" fill="#1a1a6e">SAMPLE NAME</text>
    <text x="${px(40)}" y="${px(42)}" font-size="${px(9)}" font-family="sans-serif" fill="#1a1a6e">SOMEWHERE</text>
    <text x="${px(20)}" y="${px(64)}" font-size="${px(9)}" font-family="sans-serif" fill="#1a1a6e">12 00  04 00  16 00</text>
  </svg>`;
  return sharp(b)
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toBuffer();
};

/** An A4 scan with the slips stacked down the left, `gapMm` apart (negative: overlapping). */
async function page(
  slips: Buffer[],
  { gapMm = 8, rotate = 0, extra = [] as OverlayOptions[] } = {},
) {
  const img = sharp({ create: { ...A4, channels: 3, background: '#ffffff' } }).composite([
    ...slips.map((input, i) => ({
      input,
      left: px(15),
      top: px(12 + i * (SLIP_MM.height + gapMm)),
    })),
    ...extra,
  ]);
  const flat = await img.png().toBuffer();
  return rotate ? sharp(flat).rotate(rotate, { background: '#ffffff' }).png().toBuffer() : flat;
}

beforeAll(async () => {
  [printed] = (await pdfToImages(Buffer.from(await renderTicketPdf()), DPI)) as [Buffer];
  slip = await sharp(printed)
    .extract({ left: 0, top: 0, width: px(SLIP_MM.width), height: px(SLIP_MM.height) })
    .png()
    .toBuffer();
});

describe('several slips on one page (D71)', { timeout: 120_000 }, () => {
  it('cuts a printed sheet into its four slips, each one readable', async () => {
    const split = await splitSlips(printed);
    expect(await flagsOf(split)).toEqual([[], [], [], []]);
  });

  it('keeps a page with one slip as one slip', async () => {
    const split = await splitSlips(await page([await written(slip)]));
    expect(await flagsOf(split)).toEqual([[]]);
  });

  it('cuts out a slip that lost a corner marker, in its place top to bottom, and flags it', async () => {
    const torn = await withoutMarkers(['topRight']);
    const scan = await page([await written(slip), await written(torn), await written(slip)], {
      rotate: 2,
    });
    const split = await splitSlips(scan);
    expect(await flagsOf(split)).toEqual([[], ['MARKERS_NOT_FOUND'], []]);
  });

  it('finds slips that touch or overlap a little', async () => {
    const slips = [await written(slip), await written(slip), await written(slip)];
    for (const gapMm of [0, -3]) {
      const split = await splitSlips(await page(slips, { gapMm }));
      expect(await flagsOf(split), `gap ${gapMm} mm`).toEqual([[], [], []]);
    }
  });

  it('cuts each slip out alone: nothing of a neighbour comes with it', async () => {
    const split = await splitSlips(await page([slip, slip, slip], { gapMm: 0 }));
    for (const image of split.images) {
      const { width, height } = await sharp(image).metadata();
      // The slip and its 2 mm margin, never a strip of the next slip.
      expect(width! / px(SLIP_MM.width + 4)).toBeCloseTo(1, 1);
      expect(height! / px(SLIP_MM.height + 4)).toBeCloseTo(1, 1);
    }
  });

  it('never drops a slip without markers: what is left is sent on, and the whole page is checked', async () => {
    const bare = await written(
      await withoutMarkers(['topLeft', 'topRight', 'bottomLeft', 'bottomRight']),
    );
    const split = await splitSlips(await page([await written(slip), bare, await written(slip)]));
    // The two slips found, then the rest of the page with the slips found whited out; a person
    // checks every image of the page.
    expect(split.images).toHaveLength(3);
    expect(split.check).toBe(true);
    expect(await flagsOf(split)).toEqual([
      ['MARKERS_NOT_FOUND'],
      ['MARKERS_NOT_FOUND'],
      ['MARKERS_NOT_FOUND'],
    ]);
  });

  it('sends every image of a page with slips stacked deep over each other to a person', async () => {
    // A slip covering 9–20 mm of the next can hide markers so that frames are found wrongly.
    const slips = [await written(slip), await written(slip), await written(slip)];
    for (const gapMm of [-10, -14, -18, -20]) {
      const split = await splitSlips(await page(slips, { gapMm }));
      const flags = await flagsOf(split);
      expect(
        flags.every((f) => f.length > 0),
        `gap ${gapMm} mm: ${JSON.stringify(flags)}`,
      ).toBe(true);
    }
  });

  it('makes nothing more of a stray corner square left on a badly cut slip', async () => {
    const square = {
      input: {
        create: {
          width: px(MARKER_MM.size),
          height: px(MARKER_MM.size),
          channels: 3 as const,
          background: '#000000',
        },
      },
      left: px(185),
      top: px(150),
    };
    const split = await splitSlips(await page([slip, slip], { extra: [square] }));
    expect(split.images).toHaveLength(2);
  });

  it('never takes the markers of two neighbouring slips for one slip', async () => {
    // Both slips lost a bottom marker: the top markers of one and the next form a frame of
    // nearly the right shape, which would cut half of each and read it unflagged.
    const torn = await written(await withoutMarkers(['bottomRight']));
    for (const gapMm of [0, -3]) {
      const split = await splitSlips(await page([torn, torn, torn], { gapMm }));
      expect(await flagsOf(split), `gap ${gapMm} mm`).toEqual([
        ['MARKERS_NOT_FOUND'],
        ['MARKERS_NOT_FOUND'],
        ['MARKERS_NOT_FOUND'],
      ]);
      for (const image of split.images) {
        const { height } = await sharp(image).metadata();
        expect(height! / px(SLIP_MM.height + 4), `gap ${gapMm} mm`).toBeCloseTo(1, 1);
      }
    }
  });

  it('finds slips with a solid, marker-sized patch inside (a scribbled-out box)', async () => {
    const patch = {
      input: {
        create: { width: px(6), height: px(6), channels: 3 as const, background: '#000000' },
      },
      left: px(60),
      top: px(48),
    };
    const scribbled = await sharp(await written(slip))
      .composite([patch])
      .png()
      .toBuffer();
    const split = await splitSlips(await page([scribbled, await written(slip), scribbled]));
    expect(await flagsOf(split)).toEqual([[], [], []]);
  });

  it('never sends what is left of a page as a clean slip', async () => {
    // A slip with two markers left cannot be found; the rest of the page holds it.
    const half = await written(await withoutMarkers(['topRight', 'bottomRight']));
    const split = await splitSlips(await page([await written(slip), half]));
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND'], ['MARKERS_NOT_FOUND']]);
  });

  it('sends on a slip without markers written in light pen', async () => {
    const light = async (b: Buffer) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px(SLIP_MM.width)}" height="${px(SLIP_MM.height)}">
        <text x="${px(40)}" y="${px(42)}" font-size="${px(8)}" font-family="sans-serif" fill="#5a5aa0">SOMEWHERE</text>
        <text x="${px(20)}" y="${px(64)}" font-size="${px(8)}" font-family="sans-serif" fill="#5a5aa0">08 00  04 00  12 00</text>
      </svg>`;
      return sharp(b)
        .composite([{ input: Buffer.from(svg) }])
        .png()
        .toBuffer();
    };
    const bare = await light(
      await withoutMarkers(['topLeft', 'topRight', 'bottomLeft', 'bottomRight']),
    );
    const split = await splitSlips(await page([slip, bare]));
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND'], ['MARKERS_NOT_FOUND']]);
  });

  it('sends to a person a page of slips photographed at an angle, kept whole', async () => {
    // Too far off the printed proportions to be cut up, yet reading would find one slip in it
    // and miss the rest.
    const slips = [await written(slip), await written(slip), await written(slip)];
    for (const stretch of [1.1, 1.2]) {
      const flat = await page(slips);
      const scan = await sharp(flat)
        .resize(Math.round(A4.width * stretch), A4.height, { fit: 'fill' })
        .png()
        .toBuffer();
      const split = await splitSlips(scan);
      expect(split.images, `stretch ${stretch}`).toEqual([scan]);
      expect(split.check, `stretch ${stretch}`).toBe(true);
    }
  });

  it('keeps one slip photographed at an angle as before, not for a person to check', async () => {
    const flat = await page([await written(slip)]);
    const scan = await sharp(flat)
      .resize(Math.round(A4.width * 1.15), A4.height, { fit: 'fill' })
      .png()
      .toBuffer();
    const split = await splitSlips(scan);
    expect(split.check).toBe(false);
    expect(await flagsOf(split)).toEqual([[]]);
  });

  it('keeps a page with no slip on it exactly as scanned', async () => {
    const blank = await sharp({ create: { ...A4, channels: 3, background: '#ffffff' } })
      .jpeg()
      .toBuffer();
    expect(await splitSlips(blank)).toEqual({ images: [blank], check: false });
  });
});
