// Pipeline step 2 (section 4), run by the worker: each slip on each page of an upload becomes an
// image and a ticket waiting to be read (D71: a page can hold several slips); then the file as
// uploaded is deleted, since one upload can hold tickets of two months and each page is deleted
// with its own month. Then the upload is queued to be read.
import { Injectable, Logger } from '@nestjs/common';
import { MAX_UPLOAD_BYTES } from '@tally/shared';
import { CHECK_SUFFIX, imageToJpeg, pdfPageToJpeg, splitSlips } from '@tally/shared/imaging';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromPrisma, PgBoss } from 'pg-boss';
import { PrismaClient } from '../generated/prisma/client.ts';
import { safeError } from '../observability.ts';
import { READ_UPLOAD } from '../queue.ts';
import { Storage, saveTo } from '../storage.ts';

/** A split stops in good time before its job expires (30 minutes, queue.ts), page by page. */
const SPLIT_DEADLINE_MS = 25 * 60_000;

/**
 * Each page has this many ticket numbers (pageIndex = page × 10 + slip), more than the slips and
 * remainder one page can give (MAX_SLIPS_PER_PAGE + 1). pageIndex only orders tickets and groups
 * the shifts of one scan; it is never shown.
 */
export const SLOTS_PER_PAGE = 10;

@Injectable()
export class Splitter {
  private readonly log = new Logger(Splitter.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly boss: PgBoss,
    private readonly storage: Storage,
  ) {}

  /**
   * Safe to run again after a crash: pages already stored are skipped. One page that cannot be
   * turned into an image does not stop the others (principle 4): it is tried again with the job,
   * and on the last attempt it is recorded on the upload so the user can scan it again.
   */
  async split(
    uploadId: string,
    { lastAttempt, deadlineMs = SPLIT_DEADLINE_MS }: { lastAttempt: boolean; deadlineMs?: number },
  ) {
    const stopAt = Date.now() + deadlineMs;
    const upload = await this.prisma.upload.findUnique({
      where: { id: uploadId },
      include: { tickets: { select: { s3KeyPage: true, pageIndex: true } } },
    });
    const original = upload?.s3KeyOriginal;
    if (!upload || !original) return; // already split
    // A page's tickets are made together, so a page with any ticket is done. Its number is read
    // from the image's name, which also fits pages split before D71 (`<page>.jpg`).
    const done = new Set(
      upload.tickets.map((t) => Number(/\/(\d+)(?:-\d+)?(?:-check)?\.jpg$/.exec(t.s3KeyPage)?.[1])),
    );
    // A split begun before D71 numbered its tickets by page alone; the slips of the pages left
    // are numbered after them, so no two tickets of the upload share a number.
    const old = upload.tickets.filter((t) => /\/\d+\.jpg$/.test(t.s3KeyPage));
    const base = old.length ? (Math.max(...old.map((t) => t.pageIndex)) + 1) * SLOTS_PER_PAGE : 0;
    const pages = upload.pageCount!;
    const failed: number[] = [];
    // A refused page has no ticket, so a split run again after a crash looks at it again.
    const mixed: number[] = [];
    // shortcut: a page done in an earlier attempt keeps -1; fine for a rough note (D77).
    const ink: number[] = Array<number>(pages).fill(-1);
    let unusable = false;

    if (done.size < pages) {
      const dir = await mkdtemp(join(tmpdir(), 'tally-split-'));
      try {
        const file = await this.storage.get(original);
        const path = join(dir, 'file');
        // Only the file that passed the checks at upload is split (section 4): its signed upload
        // link works for a few minutes, so another file could have been put in its place.
        // One gone from storage (kept 2 days, section 12) can never be split: it must be scanned
        // again, and an upload left waiting for it would keep every month from closing.
        unusable = !file || file.size > MAX_UPLOAD_BYTES;
        if (unusable) file?.body.destroy();
        else unusable = (await saveTo(file!.body, path)) !== upload.sha256;
        if (unusable) this.log.warn(`Upload ${uploadId}: the file changed or is gone.`);
        for (let page = 0; page < pages; page++) {
          if (done.has(page)) continue;
          // Out of time: the rest wait for the next attempt (pages done are kept), or fail.
          if (unusable || Date.now() >= stopAt) {
            failed.push(page);
            continue;
          }
          try {
            const image =
              upload.mime === 'application/pdf'
                ? await pdfPageToJpeg(path, page)
                : await imageToJpeg(await readFile(path));
            // Another kind of ticket (D68) is never cut up or read: a person types it in from the
            // scan. Sent as such before D76; since then the page tells.
            const split = upload.freeForm
              ? { images: [], check: false, other: image, inkMm2: null, mixed: false }
              : await splitSlips(image);
            const { images, check, other, inkMm2 } = split;
            if (inkMm2 !== null) ink[page] = Math.round(inkMm2);
            // A Tally slip and something else on one page (D77): nothing on it is read or kept,
            // and the person is asked to scan it again, Tally slips apart from other tickets.
            if (split.mixed) {
              mixed.push(page);
              continue;
            }
            const tickets = [];
            for (const [slip, slipImage] of [...images, ...(other ? [other] : [])].entries()) {
              const s3KeyPage = `pages/${uploadId}/${page}-${slip}${check ? CHECK_SUFFIX : '.jpg'}`;
              await this.storage.put(s3KeyPage, slipImage, 'image/jpeg');
              tickets.push({
                uploadId,
                pageIndex: base + page * SLOTS_PER_PAGE + slip,
                s3KeyPage,
                ...(slip === images.length && {
                  freeForm: true,
                  status: 'needs_manual_entry' as const,
                }),
              });
            }
            await this.prisma.ticket.createMany({ data: tickets });
          } catch (e) {
            this.log.warn({
              msg: 'page not split',
              uploadId,
              page: page + 1,
              ...safeError(e),
            });
            failed.push(page);
          }
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    // A replaced or missing file is not tried again: it would fail the same way.
    if (failed.length > 0 && !lastAttempt && !unusable) {
      throw new Error(`Upload ${uploadId}: ${failed.length} page(s) failed; trying again.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.upload.update({
        where: { id: uploadId },
        data: { s3KeyOriginal: null, failedPages: failed, mixedPages: mixed, inkMm2: ink },
      });
      await this.boss.send(READ_UPLOAD, { uploadId }, { db: fromPrisma(tx) });
    });
    // shortcut: a crash between these two steps leaves the file in storage; the bucket's rule for
    // uploads/ deletes it after 2 days (section 12).
    await this.storage.remove(original);
  }
}
