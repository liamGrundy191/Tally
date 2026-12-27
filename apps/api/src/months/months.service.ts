// Months (section 6.1): one per calendar month, created when its first ticket arrives.
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { boxesFor, hasHebrew, normaliseName, rowKey } from '@tally/shared';
import { boxOrder } from '../lists/boxes.controller.ts';
import {
  type DownloadKind,
  type Month,
  type Prisma,
  PrismaClient,
  TicketStatus,
} from '../generated/prisma/client.ts';
import { LONG, finalGroups, lockMonth, mergeOnList, placeNamer } from './organiser.ts';

/**
 * Step 6c: the month a settled ticket date belongs to, created if this is its first ticket. Safe
 * when several tickets of a new month arrive at once.
 */
export async function monthOf(db: PrismaClient | Prisma.TransactionClient, date: Date) {
  const key = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
  const found = await db.month.findUnique({ where: { year_month: key } });
  if (found) return found;
  // A new month waits while the lists are being deleted with the last open one (5.4, D56).
  await lockNewMonth(db);
  await db.month.createMany({ data: [key], skipDuplicates: true });
  return db.month.findUniqueOrThrow({ where: { year_month: key } });
}

/**
 * Held while a month is created, and while the lists are deleted for want of an open month. Always
 * taken before a month's own lock, so the lock order stays the same everywhere.
 */
export const lockNewMonth = (db: PrismaClient | Prisma.TransactionClient) =>
  db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('new-month'))`;

@Injectable()
export class MonthsService {
  constructor(private readonly prisma: PrismaClient) {}

  async list() {
    const months = await this.prisma.month.findMany({
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });
    return this.withCounts(months);
  }

  /**
   * The time a download counts from, taken while no change to the month is half saved: a change
   * under way then would be missing from the file yet look older than it, and Close would lose it.
   */
  downloadStarts(monthId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockMonth(tx, monthId);
      return new Date();
    }, LONG);
  }

  /**
   * Closing needs one download of each file (6.1). Recorded after the file is built, under the
   * month's lock, so a download that races with Close is refused rather than left behind.
   */
  async recordDownload(userId: string, monthId: string, kind: DownloadKind, madeAt: Date) {
    await this.prisma.$transaction(async (tx) => {
      await lockMonth(tx, monthId);
      const month = await tx.month.findUnique({ where: { id: monthId } });
      if (month?.status !== 'open') {
        throw new ConflictException('This month is being closed or is closed.');
      }
      await tx.download.create({ data: { monthId, kind, userId, createdAt: madeAt } });
    }, LONG);
  }

  async get(id: string) {
    const month = await this.prisma.month.findUnique({ where: { id } });
    if (!month) throw new NotFoundException('There is no such month.');
    const workplaces = await this.rows(id);
    return {
      ...(await this.withCounts([month]))[0]!,
      workplaces,
      questions: await this.questions(id, workplaces),
      notes: await this.notes(workplaces),
    };
  }

  /**
   * Notes for the month page, shown as information (D66, D79): a ready ticket on a box's list that
   * is not ticked with that box (a list changed after it was saved, or a person chose otherwise),
   * and one English name that stands for two Hebrew spellings in one place.
   */
  private async notes(workplaces: Awaited<ReturnType<typeof this.rows>>) {
    const places = await this.prisma.listEntry.findMany({ where: { kind: 'workplace' } });
    const boxes = await this.prisma.ticketBox.findMany({
      orderBy: boxOrder,
      include: { entries: true },
    });
    const unticked: { ticketId: string; name: string; place: string; boxes: string[] }[] = [];
    const sameName: { name: string; place: string }[] = [];
    for (const w of workplaces) {
      for (const r of w.rows) {
        for (const t of r.tickets) {
          if (t.status !== 'verified') continue;
          const lists = boxesFor(boxes, places, r.name, t.workplaceRaw ?? w.name);
          if (lists.length > 0 && !lists.some((b) => b.id === t.boxId)) {
            unticked.push({
              ticketId: t.id,
              name: r.name,
              place: w.name,
              boxes: lists.map((b) => b.name),
            });
          }
        }
        const spellings = new Set(
          r.tickets.flatMap((t) =>
            t.firstName && hasHebrew(t.firstName) ? [normaliseName(t.firstName)] : [],
          ),
        );
        if (spellings.size > 1) sameName.push({ name: r.name, place: w.name });
      }
    }
    return { boxUnticked: unticked, sameName };
  }

  /**
   * The open "is this the same place?" questions (5.3), one per pair of places as they are after
   * earlier merges. Each side's `id` is the one stored in the question, which "same place" takes
   * as `keepGroupId`; its name, spellings and tickets are those of the place it ended in.
   */
  private async questions(monthId: string, workplaces: Awaited<ReturnType<typeof this.rows>>) {
    const all = await this.prisma.workplaceGroup.findMany({
      where: { monthId },
      select: { id: true, mergedIntoId: true, displayName: true },
    });
    const top = finalGroups(all);
    const stored = new Map(all.map((g) => [g.id, g.displayName]));
    const list = await this.prisma.listEntry.findMany({ where: { kind: 'workplace' } });
    const flags = await this.prisma.flag.findMany({
      where: { code: 'WORKPLACE_SIMILAR', resolvedAt: null, ticket: { monthId } },
      select: { id: true, detail: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const places = new Map(workplaces.map((w) => [w.groupId, w]));
    const cards = new Map<string, { flagId: string; groups: object[] }>();
    for (const f of flags) {
      const ids = (f.detail as { groups: string[] }).groups;
      const sides = ids.map((id) => ({ id, place: places.get(top(id)) }));
      const key = sides
        .map((s) => s.place?.groupId)
        .sort()
        .join();
      if (cards.has(key) || sides[0]!.place === sides[1]!.place) continue;
      if (sides.some((s) => !s.place)) continue;
      cards.set(key, {
        flagId: f.id,
        groups: sides.map(({ id, place }, i) => {
          const tickets = [...place!.rows.flatMap((r) => r.tickets), ...place!.unnamed];
          const other = sides[1 - i]!.place!;
          return {
            id,
            name: place!.name,
            // The name the place shows if this side is kept: the list's name can win (D78).
            keeps: mergeOnList(stored.get(place!.groupId)!, stored.get(other.groupId)!, list).name,
            spellings: place!.spellings,
            tickets: tickets.length,
            ticketId: tickets[0]?.id ?? null,
          };
        }),
      });
    }
    return [...cards.values()];
  }

  /**
   * The month page's tickets by workplace and row (section 9): one row per confirmed name, compared
   * ignoring capitals and spaces (5.2). Tickets with no confirmed name yet are listed apart.
   */
  async rows(monthId: string, db: PrismaClient | Prisma.TransactionClient = this.prisma) {
    const groups = await db.workplaceGroup.findMany({
      where: { monthId, mergedIntoId: null },
      // Fixed order for places shown with one name, so the Excel and the ZIP number them alike.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        tickets: {
          where: { status: { not: 'excluded' } },
          orderBy: [{ shiftDate: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            version: true,
            workerName: true,
            shiftDate: true,
            totalMinutes: true,
            status: true,
            workplaceRaw: true,
            firstName: true,
            boxId: true,
            freeForm: true,
          },
        },
      },
    });
    // Every place by its workplace-list name (D78), in the Excel, the PDFs and on the page alike.
    const named = await placeNamer(db);
    const places = groups.map((g) => {
      const rows = new Map<string, { name: string; tickets: typeof g.tickets }>();
      for (const t of g.tickets.filter((t) => t.workerName)) {
        const key = rowKey(t.workerName!);
        const row = rows.get(key) ?? { name: t.workerName!, tickets: [] };
        row.tickets.push(t);
        rows.set(key, row);
      }
      return {
        groupId: g.id,
        name: named(g.displayName),
        // How the place was written on its tickets, to help decide a "same place" question.
        spellings: [...new Set(g.tickets.map((t) => t.workplaceRaw!))],
        rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)),
        unnamed: g.tickets.filter((t) => !t.workerName),
      };
    });
    return places.sort((a, b) => a.name.localeCompare(b.name)); // stable: ties keep their age order
  }

  /** Each month with its tickets counted by status (section 9: "640 tickets, 12 need review"). */
  private async withCounts(months: Month[]) {
    const counts = await this.prisma.ticket.groupBy({
      by: ['monthId', 'status'],
      where: { monthId: { in: months.map((m) => m.id) } },
      _count: { _all: true },
    });
    return months.map((m) => ({
      id: m.id,
      year: m.year,
      month: m.month,
      status: m.status,
      closedAt: m.closedAt,
      summaryTicketCount: m.summaryTicketCount,
      summaryTotalMinutes: m.summaryTotalMinutes,
      tickets: Object.fromEntries(
        Object.values(TicketStatus).map((s) => [
          s,
          counts.find((c) => c.monthId === m.id && c.status === s)?._count._all ?? 0,
        ]),
      ),
    }));
  }
}
