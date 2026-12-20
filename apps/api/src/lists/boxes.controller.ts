// Ticket boxes the agency names (D79): "57 rate", "Morning". Each is a box on the ticket, rows below
// a workplace's total and a totals column; its list only sends a ticket to a person, pre-ticked.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { MAX_BOXES, boxSchema, headingKey, parseList, putListSchema } from '@tally/shared';
import { Access, CurrentUser } from '../auth/access.ts';
import type { SessionUser } from '../auth/http.ts';
import { audit } from '../audit.ts';
import { type Prisma, PrismaClient } from '../generated/prisma/client.ts';
import { lockList } from '../months/organiser.ts';
import { validate } from '../validate.ts';

type Tx = Prisma.TransactionClient;
const uuid = new ParseUUIDPipe({ version: '4' });

/** The boxes, in the order their columns appear (the order they were made). */
export const boxOrder = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

@Controller('boxes')
@Access('reviewer')
export class BoxesController {
  constructor(private readonly prisma: PrismaClient) {}

  @Get()
  list() {
    return this.prisma.ticketBox.findMany({
      orderBy: boxOrder,
      select: {
        id: true,
        name: true,
        heading: true,
        entries: { select: { name: true, spellings: true }, orderBy: { name: 'asc' } },
      },
    });
  }

  @Post()
  async add(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    const box = validate(boxSchema, body);
    await this.change(async (tx) => {
      if ((await tx.ticketBox.count()) >= MAX_BOXES) {
        throw new BadRequestException(`Tally holds at most ${MAX_BOXES} boxes.`);
      }
      await this.unique(tx, box);
      const made = await tx.ticketBox.create({ data: box });
      await audit(tx, {
        userId: user.id,
        action: 'add-box',
        entity: 'TicketBox',
        entityId: made.id,
        after: box,
      });
    });
    return this.list();
  }

  @Put(':id')
  async rename(
    @CurrentUser() user: SessionUser,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    const box = validate(boxSchema, body);
    await this.change(async (tx) => {
      const before = await this.found(tx, id);
      await this.unique(tx, box, id);
      await tx.ticketBox.update({ where: { id }, data: box });
      await audit(tx, {
        userId: user.id,
        action: 'rename-box',
        entity: 'TicketBox',
        entityId: id,
        before: { name: before.name, heading: before.heading },
        after: box,
      });
    });
    return this.list();
  }

  /** Replaces the box's list with the pasted text ("Avi Cohen = place = place"). */
  @Put(':id/list')
  async replaceList(
    @CurrentUser() user: SessionUser,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseList('box', validate(putListSchema, body).text);
    if (!parsed.ok) throw new BadRequestException(parsed.problem);
    await this.prisma.$transaction(async (tx) => {
      await lockList(tx, 'boxes'); // the lists' purge takes it too
      await this.found(tx, id);
      const before = await tx.boxEntry.deleteMany({ where: { boxId: id } });
      await tx.boxEntry.createMany({ data: parsed.entries.map((e) => ({ boxId: id, ...e })) });
      // The counts only: the names are not kept in the audit trail, which outlives the lists.
      await audit(tx, {
        userId: user.id,
        action: 'replace-box-list',
        entity: 'TicketBox',
        entityId: id,
        before: { entries: before.count },
        after: { entries: parsed.entries.length },
      });
    });
    return this.list();
  }

  /** A box no ticket uses can go; one in use would move its hours to רגיל unseen, so it stays. */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: SessionUser, @Param('id', uuid) id: string) {
    await this.change(async (tx) => {
      const box = await this.found(tx, id);
      // FOR UPDATE: a save holding the box FOR SHARE finishes first, and is counted here.
      await tx.$queryRaw`SELECT "id" FROM "TicketBox" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const used = await tx.ticket.count({ where: { boxId: id } });
      if (used > 0) {
        throw new ConflictException(
          `${used === 1 ? '1 ticket uses' : `${used} tickets use`} the box ${box.name} (removed ` +
            'tickets count too), so it stays. Untick it on those tickets first, or rename the ' +
            'box instead.',
        );
      }
      await tx.ticketBox.delete({ where: { id } });
      await audit(tx, {
        userId: user.id,
        action: 'delete-box',
        entity: 'TicketBox',
        entityId: id,
        before: { name: box.name, heading: box.heading },
      });
    });
  }

  /**
   * One box change at a time (names stay unique), and the open months' Excel changes with it
   * (a column added, renamed or gone): Close asks for a new download (6.1).
   */
  private async change(fn: (tx: Tx) => Promise<void>) {
    await this.prisma.$transaction(async (tx) => {
      await lockList(tx, 'boxes');
      // Months before the box, as a ticket save locks them (month, then box): no deadlock.
      await tx.month.updateMany({
        where: { status: 'open' },
        data: { lastActivityAt: new Date() },
      });
      await fn(tx);
    });
  }

  private async found(tx: Tx, id: string) {
    const box = await tx.ticketBox.findUnique({ where: { id } });
    if (!box) throw new NotFoundException('There is no such box. Reload the page.');
    return box;
  }

  /** Names and headings compared ignoring capitals and spaces, as Excel and a reader would. */
  private async unique(tx: Tx, box: { name: string; heading: string }, except?: string) {
    const key = headingKey;
    for (const other of await tx.ticketBox.findMany({ where: { id: { not: except } } })) {
      if (key(other.name) === key(box.name)) {
        throw new BadRequestException(`There is already a box named ${other.name}.`);
      }
      if (key(other.heading) === key(box.heading)) {
        throw new BadRequestException(`The box ${other.name} already has that Excel heading.`);
      }
    }
  }
}
