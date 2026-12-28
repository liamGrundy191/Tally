// Pipeline steps 3–7 (section 4), run by the worker for one upload at a time: the second look at
// names (6a) needs every ticket of the upload read first, and batch mode sends each round of the
// whole upload as one batch.
import { Injectable, Logger } from '@nestjs/common';
import {
  type ExtractionResult,
  type Flag,
  type ReadSpeed,
  TEMPLATE_V1,
  englishName,
  hasHebrew,
  normaliseName,
  boxesFor,
} from '@tally/shared';
import {
  type BatchItem,
  type ReadTicket,
  type TicketExtractor,
  readBatch,
  withRetries,
} from '@tally/shared/extraction';
import { CHECK_SUFFIX, prepareTicket } from '@tally/shared/imaging';
import { createHash } from 'node:crypto';
import { Prisma, PrismaClient } from '../generated/prisma/client.ts';
import { monthOf } from '../months/months.service.ts';
import { LONG, Organiser, entriesOf, lockMonth } from '../months/organiser.ts';
import { Storage } from '../storage.ts';
import { ReadingConfig } from './config.ts';

/** Readings at once for an upload read straight away (section 10: concurrency 4). */
const CONCURRENCY = 4;

@Injectable()
export class Reader {
  private readonly log = new Logger(Reader.name);

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: Storage,
    private readonly config: ReadingConfig,
    private readonly organiser: Organiser,
  ) {}

  /**
   * Safe to run again after a crash: saved tickets are skipped, saved answers are reused. A ticket
   * sent to be read again is read straight away (`speed`), whatever its upload's speed.
   */
  async read(uploadId: string, speed?: ReadSpeed) {
    const upload = await this.prisma.upload.findUnique({
      where: { id: uploadId },
      include: { tickets: { where: { status: 'processing' }, orderBy: { pageIndex: 'asc' } } },
    });
    if (!upload) return;
    if (upload.tickets.length > 0) await this.readTickets(upload.tickets, speed ?? upload.speed);
    // Also after a restart that finds every ticket saved: the month may not be organised yet.
    const months = await this.prisma.ticket.findMany({
      where: { uploadId, monthId: { not: null } },
      distinct: ['monthId'],
      select: { monthId: true },
    });
    for (const m of months) await this.organiser.organise(m.monthId!);
  }

  private async readTickets(
    tickets: { id: string; s3KeyPage: string; readRound: number }[],
    speed: ReadSpeed,
  ) {
    const lists = await this.prisma.listEntry.findMany();
    const places = lists.filter((l) => l.kind === 'workplace');
    const holding = entriesOf(places);
    const spellings = [...new Set(places.flatMap((l) => [l.name, ...l.spellings]))];
    // A spelling two places share belongs to neither (D78): a person says which place it is.
    const placeOf = new Map(
      spellings.flatMap((s) => (holding(s).length === 1 ? [[s, holding(s)[0]!.name]] : [])),
    );
    const sharedBy = (s: string) => (placeOf.has(s) ? [] : holding(s).map((l) => l.name));
    const nameEntries = lists.filter((l) => l.kind === 'name');
    const knownNames = nameEntries.flatMap((l) => [l.name, ...l.spellings]);
    // Every spelling of a listed worker gives the English name the Excel uses (5.2).
    // A spelling that two workers share ("יעל = Yael", "יעל = Yaelle") is left out: a person
    // decides which of them a ticket is.
    const englishOf = new Map<string, string>();
    const shared = new Set<string>();
    // A line with no English spelling ("יעל" alone) is named in Hebrew: it helps reading, but
    // gives no English name, so the name is asked (NAME_NOT_CONFIRMED).
    for (const l of nameEntries.filter((l) => !hasHebrew(l.name))) {
      for (const s of [l.name, ...l.spellings]) {
        const key = normaliseName(s);
        if (englishOf.has(key) && englishOf.get(key) !== l.name) shared.add(key);
        englishOf.set(key, l.name);
      }
    }
    for (const key of shared) englishOf.delete(key);

    const items: BatchItem[] = [];
    for (const t of tickets) {
      const page = await this.storage.get(t.s3KeyPage);
      if (!page) throw new Error(`The page image of ticket ${t.id} is missing from storage.`);
      // Step 3: find the corner markers, straighten, measure sharpness and brightness.
      const prepared = await prepareTicket(Buffer.concat(await page.body.toArray()), TEMPLATE_V1, {
        markers: !t.s3KeyPage.endsWith(CHECK_SUFFIX),
      });
      items.push({
        input: { id: t.id, image: prepared.ticket, crops: prepared.crops },
        imageFlags: prepared.flags,
      });
    }

    const batch = speed === 'batch';
    const reads = await readBatch(items, {
      extractor: this.saved(
        withRetries(this.config.extractor(speed), {
          firstWaitMs: this.config.firstRetryWaitMs,
        }),
        new Map(tickets.map((t) => [t.id, t.readRound])),
        knownNames,
      ),
      template: TEMPLATE_V1,
      settings: this.config.settings(),
      knownWorkplaces: spellings,
      placeOf,
      knownNames,
      concurrency: batch ? items.length : CONCURRENCY,
    });
    const boxes = await this.prisma.ticketBox.findMany({ include: { entries: true } });
    const onBox = (name: string, place: string) => boxesFor(boxes, places, name, place).length > 0;
    const again = new Set(tickets.filter((t) => t.readRound > 0).map((t) => t.id));
    for (const r of reads) {
      await this.save(r, placeOf, sharedBy, englishOf, onBox, again.has(r.id));
    }
  }

  /**
   * Keeps every answer as it arrives, and gives back a kept answer instead of asking again, so a
   * job restarted after a crash pays for no reading twice (D43). A ticket sent to be read again
   * starts a new round, which the kept answers of earlier rounds do not answer. A kept answer
   * holds when the lists have changed since (D82): it is checked against the lists of now.
   */
  private saved(
    extractor: TicketExtractor,
    rounds: ReadonlyMap<string, number>,
    listed: readonly string[],
  ): TicketExtractor {
    return {
      extract: async (input, template, pass) => {
        const round = rounds.get(input.id) ?? 0;
        // The second look (D28) adds names after the list's own; the first look adds none.
        const added = (input.knownNames ?? []).slice(listed.length);
        const listsKey = createHash('sha256')
          .update(JSON.stringify([added, round]))
          .digest('hex');
        const where = { ticketId_pass_listsKey: { ticketId: input.id, pass, listsKey } };
        const kept = await this.prisma.reading.findUnique({ where });
        if (kept) {
          const answer = kept.answer as unknown as ExtractionResult;
          // An entry that has left the list since settles nothing: a person is asked.
          const still = (match: string | null, list: readonly string[] = []) =>
            match !== null && list.includes(match) ? match : null;
          return {
            result: {
              ...answer,
              workplaceMatch: still(answer.workplaceMatch, input.knownWorkplaces),
              nameMatch: still(answer.nameMatch, input.knownNames),
            },
            model: kept.model,
            promptVersion: kept.promptVersion,
            usage: { inputTokens: 0, outputTokens: 0 }, // already paid for
          };
        }
        const r = await extractor.extract(input, template, pass);
        await this.prisma.reading.createMany({
          data: [
            {
              ticketId: input.id,
              pass,
              listsKey,
              answer: r.result as unknown as Prisma.InputJsonValue,
              model: r.model,
              promptVersion: r.promptVersion,
              inputTokens: r.usage.inputTokens,
              outputTokens: r.usage.outputTokens,
              cacheReadTokens: r.usage.cacheReadTokens ?? 0,
              cacheWriteTokens: r.usage.cacheWriteTokens ?? 0,
            },
          ],
          skipDuplicates: true,
        });
        return r;
      },
    };
  }

  /** Steps 6c and 7 for one ticket, in one transaction. */
  private async save(
    r: ReadTicket,
    placeOf: ReadonlyMap<string, string>,
    sharedBy: (spelling: string) => string[],
    englishOf: ReadonlyMap<string, string>,
    onBox: (name: string, place: string) => boolean,
    readAgain: boolean,
  ) {
    const c = r.checked;
    const flags: Flag[] = c
      ? [...c.flags]
      : [{ code: 'EXTRACTION_ERROR', detail: { error: r.error } }];
    // Ids only: the reason is in the flag, which a reviewer sees (D59).
    if (!c) this.log.warn({ msg: 'ticket not read', ticketId: r.id });
    const shared = c?.workplaceFromList ? sharedBy(c.fields.workplace!) : [];
    if (shared.length > 1) {
      const [match, ...alsoFits] = shared;
      flags.push({ code: 'MATCH_AMBIGUOUS', field: 'workplace', detail: { match, alsoFits } });
    }
    // 5.2: the name in English letters, for the worker's Excel row.
    const written = c?.fields.firstName ?? null;
    let workerName: string | null = null;
    if (written) {
      // A name in doubt gets no English spelling yet; the person settles both at once.
      const clear = !flags.some((f) => f.field === 'firstName');
      workerName = !clear
        ? null
        : (englishOf.get(normaliseName(written)) ??
          (hasHebrew(written) ? null : englishName(written)));
      // Without it the ticket has no Excel row, so it is always asked (flags more, assumes less).
      if (!workerName) {
        flags.push({ code: 'NAME_NOT_CONFIRMED', field: 'firstName', detail: { written } });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      // 6c: a ticket whose date is settled joins its month; one with any doubt about the date
      // waits outside any month until a person confirms it.
      let monthId: string | null = null;
      if (c?.fields.shiftDate && !flags.some((f) => f.field === 'date')) {
        let month = await monthOf(tx, new Date(c.fields.shiftDate));
        // Under the month's lock: a month that starts closing now must not gain a ticket the
        // purge has already passed over (6.4).
        await lockMonth(tx, month.id);
        month = await tx.month.findUniqueOrThrow({ where: { id: month.id } });
        if (month.status === 'open') monthId = month.id;
        else
          flags.push({
            code: 'MONTH_CLOSED',
            field: 'date',
            detail: { year: month.year, month: month.month },
          });
      }
      const workplace = c?.fields.workplace ?? null;
      // Only a person ticks a box, so a ticket on any box's list always waits for one (D67, D79).
      const asksBox = !!workerName && !!workplace && onBox(workerName, workplace);
      const status = !c
        ? 'needs_manual_entry'
        : // Read again at a person's request: it comes back to them, its box unset (D70).
          flags.length > 0 || this.config.reviewEverything || asksBox || readAgain
          ? 'needs_review'
          : 'verified';
      const saved = await tx.ticket.updateMany({
        where: { id: r.id, status: 'processing' }, // a ticket is saved once
        data: {
          monthId,
          templateVersion: TEMPLATE_V1.version,
          firstName: written,
          workerName,
          // A list spelling ("Einav") stands for its place, named in Hebrew (D36).
          workplaceRaw:
            workplace && c?.workplaceFromList ? (placeOf.get(workplace) ?? workplace) : workplace,
          shiftDate: c?.fields.shiftDate ? new Date(c.fields.shiftDate) : null,
          startMinutes: c?.fields.startMinutes ?? null,
          endMinutes: c?.fields.endMinutes ?? null,
          totalMinutes: c?.fields.totalMinutes ?? null,
          totalFromMath: c?.totalFromMath ?? false,
          suggestions: c?.suggestions ?? {},
          status,
          verifiedHow: status === 'verified' ? 'auto' : null,
          version: { increment: 1 }, // a review opened before this reading cannot overwrite it
        },
      });
      if (saved.count === 0) return;
      // Every confirmed name joins the names list, so it keeps up with new workers (5.4).
      if (workerName && !englishOf.has(normaliseName(workerName))) {
        await tx.listEntry.createMany({
          data: [{ kind: 'name', name: workerName }],
          skipDuplicates: true,
        });
      }
      await tx.flag.createMany({
        data: flags.map((f) => ({
          ticketId: r.id,
          code: f.code,
          field: f.field ?? null,
          detail: (f.detail ?? {}) as Prisma.InputJsonValue,
        })),
      });
      // The month's lock may be held while the organiser sorts a big month (up to 2 minutes).
    }, LONG);
  }
}
