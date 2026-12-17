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
    // The ink left beside it is measured, as a note for tuning (D77): a clean page has next to none.
    expect(split.inkMm2).toBeLessThan(10);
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

  it('never drops a slip without markers: what is left is typed in, and the whole page is checked', async () => {
    const bare = await written(
      await withoutMarkers(['topLeft', 'topRight', 'bottomLeft', 'bottomRight']),
    );
    const split = await splitSlips(await page([await written(slip), bare, await written(slip)]));
    // The two slips found are read and checked; the rest of the page, with the slips found
    // whited out, is typed in by a person (D76).
    expect(split.check).toBe(true);
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND'], ['MARKERS_NOT_FOUND']]);
    expect(split.other).not.toBeNull();
    expect(split.inkMm2).toBeGreaterThan(100);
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
    expect(split.other).toBeNull();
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
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND']]);
    expect(split.other).not.toBeNull();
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
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND']]);
    expect(split.other).not.toBeNull();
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

  it('keeps a page with no slip on it exactly as scanned, to be typed in (D76)', async () => {
    // A blank back side too: never dropped, a person removes it.
    const blank = await sharp({ create: { ...A4, channels: 3, background: '#ffffff' } })
      .jpeg()
      .toBuffer();
    expect(await splitSlips(blank)).toEqual({
      images: [],
      check: false,
      other: blank,
      inkMm2: null,
      mixed: false,
    });
  });
});

/** A black square the size of a marker, centred on (x, y) mm of the page. */
const blot = (x: number, y: number, side = MARKER_MM.size): OverlayOptions => ({
  input: { create: { width: px(side), height: px(side), channels: 3, background: '#000000' } },
  left: px(x - side / 2),
  top: px(y - side / 2),
});

/** Another kind of ticket: a printed grid with handwriting, and no corner markers. */
async function foreignTicket(extra: OverlayOptions[] = []) {
  const lines = Array.from({ length: 12 }, (_, i) => {
    const y = 40 + i * 12;
    return `<line x1="${px(20)}" y1="${px(y)}" x2="${px(190)}" y2="${px(y)}" stroke="#2a7fb8" stroke-width="${px(0.4)}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${A4.width}" height="${A4.height}">
    <rect x="${px(20)}" y="${px(20)}" width="${px(170)}" height="${px(160)}" fill="none" stroke="#2a7fb8" stroke-width="${px(0.6)}"/>
    ${lines}
    <text x="${px(30)}" y="${px(33)}" font-size="${px(7)}" font-family="sans-serif" fill="#2a7fb8">EMPLOYEE NO.  NAME</text>
    <text x="${px(40)}" y="${px(62)}" font-size="${px(8)}" font-family="sans-serif" fill="#1a1a6e">10:00  00:20</text>
    <text x="${px(40)}" y="${px(74)}" font-size="${px(8)}" font-family="sans-serif" fill="#1a1a6e">12:00  03:20</text>
  </svg>`;
  return sharp({ create: { ...A4, channels: 3, background: '#ffffff' } })
    .composite([{ input: Buffer.from(svg) }, ...extra])
    .png()
    .toBuffer();
}

/** A slip whose top is cut off down through its top markers by `fraction` of their height. */
const cutTop = (fraction: number) =>
  sharp(slip)
    .composite([
      {
        input: {
          create: {
            width: px(SLIP_MM.width),
            height: px(MARKER_MM.inset + fraction * MARKER_MM.size),
            channels: 3,
            background: '#ffffff',
          },
        },
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer();

describe('Tally tickets and other tickets told apart (D76)', { timeout: 120_000 }, () => {
  it('reads a slip alone on its page that lost one corner marker', async () => {
    const torn = await written(await withoutMarkers(['topRight']));
    const split = await splitSlips(await page([torn]));
    expect(split.other).toBeNull();
    expect(await flagsOf(split)).toEqual([['MARKERS_NOT_FOUND']]);
  });

  it('never reads a slip with only two markers as a clean slip: a person types it in', async () => {
    const half = await written(await withoutMarkers(['topRight', 'bottomRight']));
    const split = await splitSlips(await page([half]));
    // Typed in; or, where two letters happen to stand in for the lost markers (the fonts differ
    // between machines), read whole for a person to check, with the page also kept to type in.
    expect(split.other).not.toBeNull();
    expect(split.images.length === 0 || split.check).toBe(true);
  });

  it('leaves another kind of ticket to be typed in, even with a marker-like blot or two', async () => {
    for (const blots of [[], [blot(150, 120)], [blot(150, 120), blot(60, 200)]]) {
      const scan = await foreignTicket(blots);
      expect(await splitSlips(scan), `${blots.length} blot(s)`).toEqual({
        images: [],
        check: false,
        other: scan,
        inkMm2: null,
        mixed: false,
      });
    }
  });

  it('reads another ticket whose blots line up exactly like markers, and flags it', async () => {
    // Three blots at a right angle in a slip's proportions: taken for a slip that lost a marker.
    // Never read as clean: a person checks it.
    const w = SLIP_MM.width - 2 * (MARKER_MM.inset + MARKER_MM.size / 2);
    const h = SLIP_MM.height - 2 * (MARKER_MM.inset + MARKER_MM.size / 2);
    // Placed between the card's ruled lines, which would join a blot to them.
    const scan = await foreignTicket([blot(30, 48), blot(30 + w, 48), blot(30, 48 + h)]);
    const split = await splitSlips(scan);
    expect(split.images).toHaveLength(1);
    for (const flags of await flagsOf(split)) expect(flags).toContain('MARKERS_NOT_FOUND');
  });

  it('reads a slip whose top markers are cut off by up to half', async () => {
    for (const fraction of [0.25, 0.5]) {
      const split = await splitSlips(await page([await written(await cutTop(fraction))]));
      expect(split.other, `cut ${fraction}`).toBeNull();
      expect(split.images, `cut ${fraction}`).toHaveLength(1);
    }
  });

  it('leaves a slip whose top markers are cut off by more than half to be typed in', async () => {
    const scan = await page([await written(await cutTop(0.8))]);
    expect((await splitSlips(scan)).other).toEqual(scan);
  });

  it('reads a slip cut off at the very top of the scan, along its dark edge line', async () => {
    // The scanner draws a dark line along the page edge; the cut markers touch it.
    const cut = await written(await cutTop(0.25));
    const top = px(MARKER_MM.inset + 0.25 * MARKER_MM.size);
    const edged = await sharp({ create: { ...A4, channels: 3, background: '#ffffff' } })
      .composite([
        {
          input: await sharp(cut)
            .extract({ left: 0, top, width: px(SLIP_MM.width), height: px(SLIP_MM.height) - top })
            .toBuffer(),
          left: px(15),
          top: 0,
        },
        {
          input: { create: { width: A4.width, height: px(1), channels: 3, background: '#000000' } },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    const split = await splitSlips(edged);
    expect(split.other).toBeNull();
    expect(split.images).toHaveLength(1);
  });

  it('notices a sticky note beside two slips: its paper and thin pen count as ink (D77)', async () => {
    const note = `<svg xmlns="http://www.w3.org/2000/svg" width="${px(50)}" height="${px(50)}">
      <rect width="100%" height="100%" fill="#fff59d"/>
      <text x="${px(5)}" y="${px(20)}" font-size="${px(6)}" font-family="sans-serif" fill="#3949ab">Noa 7-15</text>
    </svg>`;
    const slips = [await written(slip), await written(slip)];
    const split = await splitSlips(
      await page(slips, { extra: [{ input: Buffer.from(note), left: px(40), top: px(200) }] }),
    );
    // Before D77 the contrast stretch, set by the slips' markers, hid the note: about 30 mm².
    expect(split.inkMm2).toBeGreaterThan(1000);
    expect(split.other).not.toBeNull();
    expect(split.mixed).toBe(true);
  });

  it('never reads the back of a two-sided scan, where the slips show through faintly', async () => {
    const front = await page([await written(slip), await written(slip), await written(slip)]);
    // Mirrored and faint: the darkest mark is 10 grey levels under the paper.
    const back = await sharp(front)
      .flop()
      .linear(10 / 255, 245)
      .png()
      .toBuffer();
    const split = await splitSlips(back);
    expect(split.images).toEqual([]);
    expect(split.other).toEqual(back);
  });

  it('types in another ticket beside a slip known from three markers, and reads the slip', async () => {
    const torn = await written(await withoutMarkers(['topRight']));
    const card = `<svg xmlns="http://www.w3.org/2000/svg" width="${A4.width}" height="${A4.height}">
      ${Array.from({ length: 8 }, (_, i) => `<line x1="${px(20)}" y1="${px(150 + i * 12)}" x2="${px(190)}" y2="${px(150 + i * 12)}" stroke="#2a7fb8" stroke-width="${px(0.5)}"/>`).join('')}
      <text x="${px(30)}" y="${px(162)}" font-size="${px(8)}" font-family="sans-serif" fill="#1a1a6e">10:00  00:20  12:00</text>
    </svg>`;
    const split = await splitSlips(await page([torn], { extra: [{ input: Buffer.from(card) }] }));
    expect(split.images).toHaveLength(1);
    expect(split.check).toBe(true);
    expect(split.other).not.toBeNull();
    // Not refused (D77): a slip known from three marks may be a time card's letters, which
    // scanning again would never change.
    expect(split.mixed).toBe(false);
  });

  it('keeps the markers of a slip photographed on a dark table, close to the edge', async () => {
    const photo = await sharp({ create: { ...A4, channels: 3, background: '#202020' } })
      .composite([{ input: await written(slip), left: px(15), top: px(3) }])
      .png()
      .toBuffer();
    expect((await splitSlips(photo)).images).toHaveLength(1);
  });

  it('still finds the slips of a page scanned at 150 DPI', async () => {
    const low = await sharp(printed)
      .resize(Math.round((A4.width * 150) / DPI))
      .png()
      .toBuffer();
    const split = await splitSlips(low);
    expect(split.images).toHaveLength(4);
    expect(split.other).toBeNull();
  });
});
