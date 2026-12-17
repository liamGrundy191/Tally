// Pipeline steps 2–3 (plan section 4): normalise, find the corner markers, straighten the
// ticket, cut out each field, and measure sharpness and brightness.
import sharp from 'sharp';
import type { TicketImage } from '../extraction/extractor.ts';
import type { FieldKey, Flag } from '../rules/schemas.ts';
import {
  FRAME_MM,
  EXAMPLE_STRIP_MM,
  MARKER_CENTRES_MM,
  MARKER_MM,
  SLIP_MM,
  type TicketTemplate,
} from '../templates/v1.ts';
import { type Homography, type Point, apply, clockwise, distance, homography } from './geometry.ts';

export interface Grey {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Output scales: the straightened ticket for pass A, and the field crops for pass B. */
export const SLIP_PX_PER_MM = 10;
export const CROP_PX_PER_MM = 12;
const CROP_MARGIN_MM = 1.5;
const MAX_SOURCE_PX = 4000; // bounds memory on very large photos
const DETECT_PX = 1200; // marker search runs on a smaller copy

/**
 * Quality limits on the straightened ticket at SLIP_PX_PER_MM. Brightness is the mean before
 * the contrast stretch; sharpness is measured after it, so lighting does not affect it.
 * shortcut: set from four phone scans and blurred/darkened copies (sharp scans 135–179, Gaussian
 * blur σ1.5 35–59, σ2 17–41); retune on the Phase 0 set.
 */
export const QUALITY_LIMITS = { minBrightness: 120, minSharpness: 50 };

export interface PreparedTicket {
  /** The straightened ticket when the markers were found, otherwise the normalised page. */
  ticket: TicketImage;
  /** One crop per field, only when the markers were found. */
  crops?: Record<FieldKey, TicketImage>;
  markersFound: boolean;
  quality: { brightness: number; sharpness: number | null };
  flags: Flag[];
}

async function toGrey(image: Buffer, maxSide: number, stretch = false): Promise<Grey> {
  let s = sharp(image)
    .rotate() // apply EXIF orientation
    .flatten({ background: '#ffffff' })
    .greyscale()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });
  if (stretch) s = s.normalise();
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.length),
    width: info.width,
    height: info.height,
  };
}

const toJpeg = async (g: Grey): Promise<TicketImage> => ({
  data: await sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } })
    .jpeg({ quality: 90 })
    .toBuffer(),
  mediaType: 'image/jpeg',
});

/** Step 2: apply phone rotation, greyscale, cap the long edge at 2000 px, JPEG. */
export async function normaliseImage(image: Buffer): Promise<Buffer> {
  return sharp(image)
    .rotate()
    .flatten({ background: '#ffffff' })
    .greyscale()
    .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
}

interface Blob {
  centre: Point;
  area: number;
}

/** Solid, roughly square dark patches: candidates for the corner markers. */
function darkBlobs(img: Grey, threshold = 80): Blob[] {
  const { data, width, height } = img;
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const blobs: Blob[] = [];
  const maxSide = 0.15 * Math.max(width, height);
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || data[start]! >= threshold) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let count = 0,
      sumX = 0,
      sumY = 0;
    let minX = width,
      maxX = 0,
      minY = height,
      maxY = 0;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % width;
      const y = (i - x) / width;
      count++;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= data.length || seen[j] || data[j]! >= threshold) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === width - 1)) continue;
        seen[j] = 1;
        stack[top++] = j;
      }
    }
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    const solid = count / (w * h) >= 0.5;
    const squarish = Math.max(w, h) / Math.min(w, h) <= 2;
    if (w >= 5 && h >= 5 && solid && squarish && Math.max(w, h) <= maxSide) {
      blobs.push({ centre: { x: sumX / count, y: sumY / count }, area: count });
    }
  }
  return blobs;
}

const FRAME_RATIO = FRAME_MM.width / FRAME_MM.height;

/**
 * The four blobs that best form the marker rectangle: opposite sides equal, diagonals equal,
 * the frame's width-to-height ratio, and blobs the size a marker should be. Clockwise order.
 * Markers are the largest solid marks and the ticket fills a fair part of the picture, so small
 * print (labels, digits) can never stand in for a missing marker.
 */
function findMarkerQuad(blobs: Blob[], img: Grey, opts: QuadOptions = {}): Quad | null {
  // A scribbled-out correction can be a solid patch several times a marker's size, which would
  // push the markers under the size cut-off. If nothing is found, try again without the one or
  // two largest patches; the four markers must still match each other in size (D32).
  const sorted = [...blobs].sort((a, b) => b.area - a.area);
  for (let skip = 0; skip <= 2; skip++) {
    const quad = searchQuad(sorted.slice(skip), img, opts);
    if (quad) return quad;
  }
  return null;
}

interface Quad {
  points: Point[];
  blobs: Blob[];
}

interface QuadOptions {
  /** How far the frame's proportions may be off (0.25 = 25%). */
  maxRatioError?: number;
}

function searchQuad(
  sorted: Blob[],
  img: Grey,
  { maxRatioError = 0.25 }: QuadOptions = {},
): Quad | null {
  const largest = sorted[0]?.area ?? 0;
  const cands = sorted.filter((b) => b.area >= largest / 3).slice(0, 30);
  const minLongSide = 0.25 * Math.max(img.width, img.height);
  let best: (Quad & { score: number }) | null = null;
  for (let i = 0; i < cands.length; i++)
    for (let j = i + 1; j < cands.length; j++)
      for (let k = j + 1; k < cands.length; k++)
        for (let l = k + 1; l < cands.length; l++) {
          const group = [cands[i]!, cands[j]!, cands[k]!, cands[l]!];
          const areas = group.map((b) => b.area);
          if (Math.max(...areas) / Math.min(...areas) > 3) continue;
          const p = clockwise(group.map((b) => b.centre));
          const s = [0, 1, 2, 3].map((n) => distance(p[n]!, p[(n + 1) % 4]!));
          const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b);
          const sides = rel(s[0]!, s[2]!) + rel(s[1]!, s[3]!);
          const diagonals = rel(distance(p[0]!, p[2]!), distance(p[1]!, p[3]!));
          const long = Math.max(s[0]! + s[2]!, s[1]! + s[3]!) / 2;
          const short = Math.min(s[0]! + s[2]!, s[1]! + s[3]!) / 2;
          const ratio = Math.abs(long / short - FRAME_RATIO) / FRAME_RATIO;
          const markerSide = Math.sqrt(areas.reduce((a, b) => a + b) / 4);
          const expectedSide = (long * MARKER_MM.size) / FRAME_MM.width;
          const size = markerSide / expectedSide;
          if (sides > 0.3 || diagonals > 0.1 || ratio > maxRatioError) continue;
          if (size < 0.6 || size > 1.6 || long < minLongSide) continue;
          const score = sides + diagonals + ratio;
          if (!best || score < best.score) best = { points: p, blobs: group, score };
        }
  return best;
}

/** Marker centres in slip millimetres, in the order TL, TR, BR, BL. */
const MARKERS_MM: Point[] = [
  MARKER_CENTRES_MM.topLeft,
  MARKER_CENTRES_MM.topRight,
  MARKER_CENTRES_MM.bottomRight,
  MARKER_CENTRES_MM.bottomLeft,
];

function bilinear(img: Grey, x: number, y: number): number {
  if (x < 0 || y < 0 || x > img.width - 1 || y > img.height - 1) return 255;
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, img.width - 1),
    y1 = Math.min(y0 + 1, img.height - 1);
  const fx = x - x0,
    fy = y - y0;
  const at = (xx: number, yy: number) => img.data[yy * img.width + xx]!;
  return (
    at(x0, y0) * (1 - fx) * (1 - fy) +
    at(x1, y0) * fx * (1 - fy) +
    at(x0, y1) * (1 - fx) * fy +
    at(x1, y1) * fx * fy
  );
}

/** Samples a straightened rectangle (in slip mm) out of the source image. */
function warp(
  src: Grey,
  slipToSrc: Homography,
  x0: number,
  y0: number,
  w: number,
  h: number,
  pxPerMm: number,
): Grey {
  const width = Math.round(w * pxPerMm);
  const height = Math.round(h * pxPerMm);
  const data = new Uint8Array(width * height);
  for (let v = 0; v < height; v++)
    for (let u = 0; u < width; u++) {
      const p = apply(slipToSrc, { x: x0 + (u + 0.5) / pxPerMm, y: y0 + (v + 0.5) / pxPerMm });
      data[v * width + u] = Math.round(bilinear(src, p.x, p.y));
    }
  return { data, width, height };
}

/** Mean ink (0 = white, 255 = black) in a slip-mm rectangle, sampled on a coarse grid. */
function inkIn(
  img: Grey,
  slipToImg: Homography,
  x0: number,
  y0: number,
  w: number,
  h: number,
): number {
  let sum = 0,
    n = 0;
  for (let y = y0; y < y0 + h; y += 0.5)
    for (let x = x0; x < x0 + w; x += 0.5) {
      const p = apply(slipToImg, { x, y });
      sum += 255 - bilinear(img, p.x, p.y);
      n++;
    }
  return sum / n;
}

/**
 * Which way up the ticket is. The four markers are symmetric, so the two rotations 180° apart
 * both fit. The printed example strip at the top decides: turned 180°, it would sit below the
 * time boxes, where nothing is printed or written. Handwriting cannot tip this, unlike the old
 * check (labels against the box side), which dense writing turned upside down.
 */
function orient(quad: Point[], img: Grey): Homography {
  const s0 = distance(quad[0]!, quad[1]!);
  const s1 = distance(quad[1]!, quad[2]!);
  const starts = s0 >= s1 ? [0, 2] : [1, 3]; // the side from TL to TR is a long side
  const options = starts.map((start) => {
    const ordered = [0, 1, 2, 3].map((n) => quad[(start + n) % 4]!);
    const h = homography(MARKERS_MM, ordered);
    // A band through the example strip's characters, and the same band turned 180°.
    const band = { x: SLIP_MM.width / 2 - 25, y: EXAMPLE_STRIP_MM.top + 0.5, w: 50, h: 4 };
    const top = inkIn(img, h, band.x, band.y, band.w, band.h);
    const bottom = inkIn(img, h, band.x, SLIP_MM.height - band.y - band.h, band.w, band.h);
    return { h, score: top - bottom };
  });
  return options[0]!.score >= options[1]!.score ? options[0]!.h : options[1]!.h;
}

const mean = (g: Grey) => g.data.reduce((a, b) => a + b, 0) / g.data.length;

/**
 * Stretches contrast so the darkest 1% becomes black and the lightest 1% white. Makes dim
 * photos easier to read, and makes the sharpness measure independent of lighting.
 */
function stretch(g: Grey): Grey {
  const hist = new Array<number>(256).fill(0);
  for (const v of g.data) hist[v]!++;
  const pick = (target: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) if ((acc += hist[v]!) >= target) return v;
    return 255;
  };
  const lo = pick(g.data.length * 0.01);
  const hi = pick(g.data.length * 0.99);
  if (hi <= lo) return g;
  const data = g.data.map((v) =>
    Math.max(0, Math.min(255, Math.round(((v - lo) * 255) / (hi - lo)))),
  );
  return { ...g, data };
}

/** Variance of the Laplacian: low when the image is blurred. */
function sharpness(g: Grey): number {
  const { data, width, height } = g;
  let sum = 0,
    sumSq = 0,
    n = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = data[i - 1]! + data[i + 1]! + data[i - width]! + data[i + width]! - 4 * data[i]!;
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  return sumSq / n - (sum / n) ** 2;
}

/**
 * Steps 2–3 for one page image: straighten, crop, measure. Never throws for a bad image.
 * `crops: false` skips the field crops (the review screen only shows the slip).
 */
export async function prepareTicket(
  image: Buffer,
  template: TicketTemplate,
  opts: { crops?: boolean; markers?: boolean } = {},
): Promise<PreparedTicket> {
  const flags: Flag[] = [];
  const detect = await toGrey(image, DETECT_PX, true);
  // `markers: false`: an image from a page a person must check (D71) is never straightened.
  const quad = opts.markers === false ? null : findMarkerQuad(darkBlobs(detect), detect)?.points;

  if (!quad) {
    flags.push({ code: 'MARKERS_NOT_FOUND' });
    const page = await toGrey(image, 2000);
    const brightness = mean(page);
    if (brightness < QUALITY_LIMITS.minBrightness)
      flags.push({ code: 'IMAGE_DARK', detail: { brightness } });
    // shortcut: no sharpness check without markers (no fixed scale to compare); the ticket is flagged anyway.
    return {
      ticket: { data: await normaliseImage(image), mediaType: 'image/jpeg' },
      markersFound: false,
      quality: { brightness, sharpness: null },
      flags,
    };
  }

  const src = await toGrey(image, MAX_SOURCE_PX);
  const scaleX = src.width / detect.width;
  const scaleY = src.height / detect.height;
  const slipToDetect = orient(quad, detect);
  const corners = MARKERS_MM.map((p) => apply(slipToDetect, p));
  const slipToSrc = homography(
    MARKERS_MM,
    corners.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })),
  );

  const raw = warp(src, slipToSrc, 0, 0, SLIP_MM.width, SLIP_MM.height, SLIP_PX_PER_MM);
  const brightness = mean(raw);
  const slip = stretch(raw);
  const sharp_ = sharpness(slip);
  if (brightness < QUALITY_LIMITS.minBrightness)
    flags.push({ code: 'IMAGE_DARK', detail: { brightness } });
  if (sharp_ < QUALITY_LIMITS.minSharpness)
    flags.push({ code: 'IMAGE_BLURRY', detail: { sharpness: sharp_ } });

  const crops = {} as Record<FieldKey, TicketImage>;
  for (const f of opts.crops === false ? [] : template.fields) {
    const x = FRAME_MM.x + f.box.x * FRAME_MM.width - CROP_MARGIN_MM;
    const y = FRAME_MM.y + f.box.y * FRAME_MM.height - CROP_MARGIN_MM;
    const w = f.box.w * FRAME_MM.width + 2 * CROP_MARGIN_MM;
    const h = f.box.h * FRAME_MM.height + 2 * CROP_MARGIN_MM;
    crops[f.key] = await toJpeg(stretch(warp(src, slipToSrc, x, y, w, h, CROP_PX_PER_MM)));
  }

  return {
    ticket: await toJpeg(slip),
    ...(opts.crops !== false && { crops }),
    markersFound: true,
    quality: { brightness, sharpness: sharp_ },
    flags,
  };
}

/** Slips kept from one page at most; with a remainder this stays under the 10 page numbers each page has. */
export const MAX_SLIPS_PER_PAGE = 8;
const SLIP_MARGIN_MM = 2; // kept around each slip when it is cut out
const REMAINDER_MARGIN_MM = 5; // whited out around each slip before looking for leftover ink
/**
 * Dark area left outside the slips found that makes one more image. A stray corner square is
 * about 35 mm², a filled-in slip far more.
 * shortcut: set from synthetic pages and the first real 3-per-page scan (clean pages 0–0.4 mm²,
 * a stray square 33 mm², D71); retune if extra images show up on clean pages.
 */
const MIN_REMAINDER_INK_MM2 = 100;
const PAGE_BORDER_MM = 5; // the scanner draws dark lines along the page edges
/**
 * Frame proportions allowed when looking for slips on a page. Far tighter than for one slip
 * (25%, which allows for a phone's perspective): with slips stacked, the markers of two
 * neighbours can form a frame 25% off (D71). A flatbed scan is off by well under 1%.
 */
const PAGE_RATIO_ERROR = 0.07;

/**
 * The marker frame of a slip that lost one corner marker (a hand-cut slip, a covered corner):
 * three marker-like blobs at a right angle, with the frame's proportions. The fourth corner is
 * where it would be; the slip is still flagged later, since its image has only three markers.
 */
function searchTriple(pool: Blob[], img: Grey, frameLong: number | null): Quad | null {
  const cands = [...pool].sort((a, b) => b.area - a.area).slice(0, 30);
  const minLongSide = 0.25 * Math.max(img.width, img.height);
  let best: (Quad & { score: number }) | null = null;
  for (let i = 0; i < cands.length; i++)
    for (let j = i + 1; j < cands.length; j++)
      for (let k = j + 1; k < cands.length; k++) {
        const group = [cands[i]!, cands[j]!, cands[k]!];
        const areas = group.map((b) => b.area);
        if (Math.max(...areas) / Math.min(...areas) > 3) continue;
        for (let c = 0; c < 3; c++) {
          const corner = group[c]!.centre;
          const [a, b] = group.filter((_, n) => n !== c).map((g) => g.centre) as [Point, Point];
          const la = distance(a, corner);
          const lb = distance(b, corner);
          const cos =
            ((a.x - corner.x) * (b.x - corner.x) + (a.y - corner.y) * (b.y - corner.y)) / (la * lb);
          const long = Math.max(la, lb);
          const ratio = Math.abs(long / Math.min(la, lb) - FRAME_RATIO) / FRAME_RATIO;
          const markerSide = Math.sqrt(areas.reduce((s, v) => s + v) / 3);
          const size = markerSide / ((long * MARKER_MM.size) / FRAME_MM.width);
          if (Math.abs(cos) > 0.17 || ratio > 0.07 || size < 0.6 || size > 1.6) continue;
          if (long < minLongSide) continue;
          if (frameLong !== null && Math.abs(long - frameLong) / frameLong > 0.07) continue;
          const score = ratio + Math.abs(cos);
          if (best && score >= best.score) continue;
          const fourth = { x: a.x + b.x - corner.x, y: a.y + b.y - corner.y };
          best = { points: clockwise([a, corner, b, fourth]), blobs: group, score };
        }
      }
  return best;
}

/** The slip's outline plus a margin, in the image the homography maps into (clockwise). */
const outline = (slipToImg: Homography, marginMm: number): Point[] =>
  [
    { x: -marginMm, y: -marginMm },
    { x: SLIP_MM.width + marginMm, y: -marginMm },
    { x: SLIP_MM.width + marginMm, y: SLIP_MM.height + marginMm },
    { x: -marginMm, y: SLIP_MM.height + marginMm },
  ].map((p) => apply(slipToImg, p));

/** A marker frame's long side, in pixels (points in order round the frame). */
function longSide(points: Point[]): number {
  const s = [0, 1, 2, 3].map((n) => distance(points[n]!, points[(n + 1) % 4]!));
  return Math.max(s[0]! + s[2]!, s[1]! + s[3]!) / 2;
}

/**
 * Dark area (mm²) on the page outside the given slips and their remainder margin, leaving out a
 * band along the page edges where the scanner draws lines.
 */
function inkOutside(detect: Grey, slips: Homography[], frameLong: number): number {
  const pxPerMm = frameLong / FRAME_MM.width;
  const masks = slips.map((h) => outline(h, REMAINDER_MARGIN_MM));
  const border = Math.round(PAGE_BORDER_MM * pxPerMm);
  let dark = 0;
  for (let y = border; y < detect.height - border; y++)
    for (let x = border; x < detect.width - border; x++) {
      if (detect.data[y * detect.width + x]! >= 80) continue;
      if (!masks.some((m) => inside({ x: x + 0.5, y: y + 0.5 }, m))) dark++;
    }
  return dark / pxPerMm ** 2;
}

/** Inside a convex polygon whose points go round in one direction. */
function inside(p: Point, poly: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

/**
 * Pipeline step 2 for a page of printed slips (D71): one image per slip on the page, top to
 * bottom, each cut out with everything outside the slip whited out, so a neighbouring slip can
 * never be read with it. Straightening is left to prepareTicket, as for any scan.
 * - No slip found: not a Tally ticket (D76), the page as it is, for a person to type in.
 * - Ink left outside the slips found (a slip without its markers, another kind of ticket): the
 *   page with the slips found whited out, for a person to type in.
 */
/**
 * The slips of a page to read, whether a person must check them all, and what a person types in.
 * `check` is true when something was left outside the slips found: slips stacked deep over each
 * other can then be cut wrongly, so none of that page's slips is trusted to be straightened and
 * read as a clean slip.
 */
export interface SplitPage {
  images: Buffer[];
  check: boolean;
  /** What is not a Tally slip found (D76): never read, a person types it in from this image. */
  other: Buffer | null;
  /**
   * Dark area (mm²) left outside the slips found, when a slip was found; kept as a note to tune
   * MIN_REMAINDER_INK_MM2 after the first real months (D77).
   */
  inkMm2: number | null;
  /**
   * A page of Tally slips found by all four markers, as a flatbed scan gives them, with something
   * else beside them: refused, to scan again (D77). Never set where a rescan could not help: a
   * phone photo (its table counts as ink) or slips guessed from three marks (a printed time
   * card's letters can look like that); those keep D76's way.
   */
  mixed: boolean;
}

/** An image stored with this ending is from a page a person must check: see SplitPage. */
export const CHECK_SUFFIX = '-check.jpg';

/**
 * Whites out the dark lines a scanner draws along the page edges (unbroken dark runs a quarter of
 * the page long, in rows or columns near an edge), so a slip cut off at the edge keeps its
 * markers apart from the line (D76). A marker or writing is never that long, so a marker beside
 * such a run (a dark table around a photo) is kept.
 */
function clearEdgeLines(img: Grey) {
  const { data, width, height } = img;
  const clear = (from: number, step: number, count: number) => {
    let start = -1;
    for (let i = 0; i <= count; i++) {
      if (i < count && data[from + i * step]! < 80) {
        if (start < 0) start = i;
        continue;
      }
      if (start >= 0 && i - start >= count / 4)
        for (let j = start; j < i; j++) data[from + j * step] = 255;
      start = -1;
    }
  };
  const band = (n: number) => Math.round(n * 0.03);
  for (let y = 0; y < height; y++)
    if (y < band(height) || y >= height - band(height)) clear(y * width, 1, width);
  for (let x = 0; x < width; x++)
    if (x < band(width) || x >= width - band(width)) clear(x, width, height);
}

/**
 * What on the page is more than bare paper, from the scan as it is: 0 where there is ink or
 * coloured paper, 255 elsewhere; and the page's brightness, for telling a printed marker from
 * a faint mark. The contrast stretch used to find markers hides both a sticky note and thin pen
 * beside darker slips, so a page's other ticket went unnoticed (D77, found in a stress test).
 */
async function inkMap(image: Buffer, width: number, height: number) {
  const { data, info } = await sharp(image)
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .toColourspace('srgb')
    .resize({ width, height, fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const lum = new Uint8Array(width * height);
  const chroma = new Uint8Array(width * height);
  for (let i = 0; i < lum.length; i++) {
    const [r, g, b] = [data[i * ch]!, data[i * ch + 1]!, data[i * ch + 2]!];
    lum[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  // The paper: brighter than 9 pixels in 10, whatever the scanner's or the light's white.
  const counts = new Array<number>(256).fill(0);
  for (const l of lum) counts[l]!++;
  let paper = 0;
  for (let below = 0; below + counts[paper]! < lum.length * 0.9; paper++) below += counts[paper]!;
  const ink = new Uint8Array(lum.length);
  for (let i = 0; i < lum.length; i++)
    ink[i] = lum[i]! < INK_DARKNESS * paper || chroma[i]! > INK_CHROMA ? 0 : 255;
  return { ink: { data: ink, width, height } as Grey, lum, paper };
}
/**
 * A photo's table or a scanner lid: most of the page's edge is not paper. A ticket on a scanned
 * page leaves most of the edge white, so its page can be refused and scanned again (D77).
 */
function edgeCovered({ data, width, height }: Grey) {
  const band = Math.max(1, Math.round(0.02 * Math.min(width, height)));
  let ink = 0;
  let all = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (y >= band && y < height - band && x >= band && x < width - band) continue;
      all++;
      if (data[y * width + x]! === 0) ink++;
    }
  return ink > all / 2;
}
/** Ink: darker than this share of the paper's brightness, or this coloured (0–255). */
const INK_DARKNESS = 0.75;
const INK_CHROMA = 40;
/** A printed marker is this dark against the paper; the faint marks of a page's back are not. */
const MARKER_DARKNESS = 0.6;

/** The page with the given slips and their margin whited out: what is left to type in (D76). */
async function remainder(image: Buffer, detect: Grey, slips: Homography[]) {
  const { data, info } = await sharp(image)
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const scale = info.width / detect.width;
  for (const h of slips) {
    const mask = outline(h, REMAINDER_MARGIN_MM).map((p) => ({ x: p.x * scale, y: p.y * scale }));
    const top = Math.max(0, Math.floor(Math.min(...mask.map((p) => p.y))));
    const bottom = Math.min(info.height, Math.ceil(Math.max(...mask.map((p) => p.y))));
    const left = Math.max(0, Math.floor(Math.min(...mask.map((p) => p.x))));
    const right = Math.min(info.width, Math.ceil(Math.max(...mask.map((p) => p.x))));
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++)
        if (inside({ x: x + 0.5, y: y + 0.5 }, mask))
          data.fill(255, (y * info.width + x) * ch, (y * info.width + x + 1) * ch);
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: ch } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

export async function splitSlips(image: Buffer): Promise<SplitPage> {
  const detect = await toGrey(image, DETECT_PX, true);
  clearEdgeLines(detect);
  const { ink, lum, paper } = await inkMap(image, detect.width, detect.height);
  const backdrop = edgeCovered(ink);
  clearEdgeLines(ink);
  // Marks the stretch made dark from almost nothing (the back of a two-sided scan, showing
  // through) are not markers: that page would be read as slips a second time.
  const markers = () =>
    darkBlobs(detect).filter(
      (b) =>
        lum[Math.round(b.centre.y) * detect.width + Math.round(b.centre.x)]! <
        MARKER_DARKNESS * paper,
    );
  let pool = markers();
  const found: Homography[] = []; // slip millimetres → detect pixels
  const longSides: number[] = [];
  const take = (q: Quad) => {
    const h = orient(q.points, detect);
    found.push(h);
    longSides.push(longSide(q.points));
    // Marks inside a slip found (its markers, a scribbled-out box) take no further part.
    const area = outline(h, SLIP_MARGIN_MM);
    pool = pool.filter((b) => !q.blobs.includes(b) && !inside(b.centre, area));
  };
  while (found.length < MAX_SLIPS_PER_PAGE) {
    const q = findMarkerQuad(pool, detect, { maxRatioError: PAGE_RATIO_ERROR });
    if (!q) break;
    take(q);
  }
  const quads = found.length;
  while (found.length < MAX_SLIPS_PER_PAGE) {
    const frameLong = longSides.length
      ? longSides.reduce((a, b) => a + b) / longSides.length
      : null;
    const q = searchTriple(pool, detect, frameLong);
    if (!q) break;
    take(q);
  }
  // No slip, or one slip known only from three markers (a phone photo at an angle can look like
  // that): the page as it is, as before. Reading finds one slip in it with wider limits.
  if (found.length === 0 || (quads === 0 && found.length === 1)) {
    const one = findMarkerQuad(markers(), detect);
    if (one) {
      const h = orient(one.points, detect);
      const inkMm2 = inkOutside(ink, [h], longSide(one.points));
      if (inkMm2 <= MIN_REMAINDER_INK_MM2)
        return { images: [image], check: false, other: null, inkMm2, mixed: false };
      // Ink beside that slip (several slips photographed at an angle, or another ticket): a
      // person checks the slip, and types in what is left (D76).
      return {
        images: [image],
        check: true,
        other: await remainder(image, detect, [h]),
        inkMm2,
        mixed: false,
      };
    }
    // With no slip at all the page is not a Tally ticket (D76).
    if (found.length === 0)
      return { images: [], check: false, other: image, inkMm2: null, mixed: false };
    // A slip known from three markers alone is read whole and flagged; with ink beside it, it is
    // cut out like any slip below and what is left is typed in (D76).
    const inkMm2 = inkOutside(ink, found, longSides[0]!);
    if (inkMm2 <= MIN_REMAINDER_INK_MM2)
      return { images: [image], check: false, other: null, inkMm2, mixed: false };
  }

  const { data, info } = await sharp(image)
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const scale = info.width / detect.width;
  const toSrc = (p: Point) => ({ x: p.x * scale, y: p.y * scale });
  const centreY = (h: Homography) => apply(h, { x: SLIP_MM.width / 2, y: SLIP_MM.height / 2 }).y;
  const slips = [...found].sort((a, b) => centreY(a) - centreY(b));

  const encode = (buf: Buffer, width: number, height: number) =>
    sharp(buf, { raw: { width, height, channels: ch } })
      .jpeg({ quality: 90 })
      .toBuffer();
  const pxPerMm = longSides.reduce((a, b) => a + b) / longSides.length / FRAME_MM.width;
  const bounds = (poly: Point[]) => ({
    left: Math.max(0, Math.floor(Math.min(...poly.map((p) => p.x)))),
    top: Math.max(0, Math.floor(Math.min(...poly.map((p) => p.y)))),
    right: Math.min(info.width, Math.ceil(Math.max(...poly.map((p) => p.x)))),
    bottom: Math.min(info.height, Math.ceil(Math.max(...poly.map((p) => p.y)))),
  });
  // Where every slip's markers are (or would be), so an overlapping neighbour's marker is never
  // cut out with a slip and taken for one of its own.
  const half = ((MARKER_MM.size + 3) / 2) * pxPerMm * scale;
  const markerBoxes = slips.map((h) =>
    MARKERS_MM.map((m) => toSrc(apply(h, m))).map((c) => [
      { x: c.x - half, y: c.y - half },
      { x: c.x + half, y: c.y - half },
      { x: c.x + half, y: c.y + half },
      { x: c.x - half, y: c.y + half },
    ]),
  );
  const out: Buffer[] = [];
  for (const [n, h] of slips.entries()) {
    const poly = outline(h, SLIP_MARGIN_MM).map(toSrc);
    const others = markerBoxes.filter((_, m) => m !== n).flat();
    const { left, top, right, bottom } = bounds(poly);
    const w = right - left;
    const hgt = bottom - top;
    const crop = Buffer.alloc(w * hgt * ch, 255);
    for (let y = 0; y < hgt; y++)
      for (let x = 0; x < w; x++) {
        const at = { x: left + x + 0.5, y: top + y + 0.5 };
        if (!inside(at, poly) || others.some((box) => inside(at, box))) continue;
        data.copy(
          crop,
          (y * w + x) * ch,
          ((top + y) * info.width + left + x) * ch,
          ((top + y) * info.width + left + x + 1) * ch,
        );
      }
    out.push(await encode(crop, w, hgt));
  }

  // What is left once the slips found are whited out: ink there is something not yet read.
  const frameLong = longSides.reduce((a, b) => a + b) / longSides.length;
  const inkMm2 = inkOutside(ink, slips, frameLong);
  if (inkMm2 > MIN_REMAINDER_INK_MM2) {
    const other = await remainder(image, detect, slips);
    return { images: out, check: true, other, inkMm2, mixed: quads > 0 && !backdrop };
  }
  return { images: out, check: false, other: null, inkMm2, mixed: false };
}
