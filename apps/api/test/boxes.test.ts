// D66, D79: ticket boxes ("Morning", "57 rate", and any the agency adds): a person's tick per
// ticket, rows below the workplace total, a totals column per box; the boxes' own API; and Close
// asking for new files after a change. Names here are invented.
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normaliseName } from '@tally/shared';
import { monthOf } from '../src/months/months.service.ts';
import { ReadingConfig } from '../src/reading/config.ts';
import { createAdmin } from '../src/users/create-admin.ts';
import { Browser } from './helpers/browser.ts';
import { testApp } from './helpers/test-app.ts';
import { databaseUrl, testDatabase } from './helpers/test-db.ts';
import { storageConfigured, testStorage } from './helpers/test-storage.ts';

/** Two days ahead as DD/MM/YY: in the future whenever the test runs, in any time zone. */
const inTwoDays = () => {
  const d = new Date(Date.now() + 2 * 86_400_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${two(d.getUTCFullYear() % 100)}`;
};

const OWNER = { email: 'owner@example.com', password: 'owner password 1' };
type Box = { id: string; name: string; heading: string; entries: unknown[] };

describe.skipIf(!databaseUrl || !storageConfigured)('ticket boxes (D66, D79)', () => {
  const db = testDatabase();
  const prisma = db.prisma;
  let app: INestApplication;
  let owner: Browser;
  let ownerId: string;
  let monthId: string;
  let uploadId: string;
  let book: ExcelJS.Workbook;
  const box = { morning: '', rate57: '', night: '' };
  const tickets = { minutes: 0 };
  let page = 0;
  // A saved ticket comes back with a link to its scan, which needs a bucket.
  const files = testStorage();

  beforeAll(async () => {
    await Promise.all([db.migrate(), files.create()]);
    await createAdmin(prisma, OWNER.email, OWNER.password);
    ownerId = (await prisma.user.findFirstOrThrow()).id;
    let base: string;
    // Its tickets are dated November 2026: no date is too old, whenever the test runs.
    const reading = ReadingConfig.fromEnv({ ...process.env, MAX_DATE_AGE_DAYS: '100000' });
    ({ app, base } = await testApp(db, { storage: files.storage, reading }));
    owner = new Browser(base);
    await owner.login(OWNER.email, OWNER.password);

    // The migration made Morning then 57 rate; a third box, whose heading would be a formula.
    box.morning = (await prisma.ticketBox.findFirstOrThrow({ where: { heading: 'בוקר' } })).id;
    box.rate57 = (await prisma.ticketBox.findFirstOrThrow({ where: { heading: '*57' } })).id;
    box.night = (await prisma.ticketBox.create({ data: { name: 'Night', heading: '=Night' } })).id;
    await prisma.listEntry.createMany({
      data: [
        { kind: 'workplace', name: 'חוות גולן', spellings: ['Golan Farm'] },
        { kind: 'workplace', name: 'בית הדר', spellings: [] },
      ],
    });
    await prisma.boxEntry.createMany({
      data: [
        { boxId: box.rate57, name: 'Avi', spellings: ['חוות גולן'] },
        { boxId: box.morning, name: 'Avi', spellings: ['Golan Farm'] },
        { boxId: box.morning, name: 'Dana', spellings: ['חוות גולן'] },
      ],
    });

    monthId = (await monthOf(prisma, new Date('2026-11-01'))).id;
    uploadId = (
      await prisma.upload.create({
        data: {
          uploadedById: ownerId,
          originalFilename: 'w.pdf',
          sha256: 'd79',
          mime: 'application/pdf',
        },
      })
    ).id;
    const group = async (name: string) =>
      (
        await prisma.workplaceGroup.create({
          data: { monthId, displayName: name, normalisedName: normaliseName(name) },
        })
      ).id;
    const farm = await group('חוות גולן');
    const hadar = await group('בית הדר');
    const ticket = (groupId: string, place: string, day: number, minutes: number, more = {}) => {
      tickets.minutes += minutes;
      return prisma.ticket.create({
        data: {
          uploadId,
          monthId,
          pageIndex: page++,
          s3KeyPage: `p/${page}.jpg`,
          firstName: 'אבי',
          workerName: 'Avi',
          workplaceGroupId: groupId,
          workplaceRaw: place,
          shiftDate: new Date(Date.UTC(2026, 10, day)),
          totalMinutes: minutes,
          status: 'verified',
          ...more,
        },
      });
    };
    const dana = { firstName: 'דנה', workerName: 'Dana' };
    const ticked = (boxId: string) => ({ boxId, boxSaved: true });
    await ticket(farm, 'חוות גולן', 2, 480, dana); // on the Morning list, unticked: a note
    await ticket(farm, 'חוות גולן', 3, 300); // on both lists, unticked: a note naming both
    await ticket(farm, 'חוות גולן', 3, 240, ticked(box.rate57));
    await ticket(farm, 'חוות גולן', 4, 120, ticked(box.rate57));
    await ticket(farm, 'חוות גולן', 5, 90, { ...dana, ...ticked(box.morning) });
    await ticket(hadar, 'בית הדר', 1, 60, ticked(box.rate57)); // only a *57 row here
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([db.drop(), files.drop()]);
  });

  const download = async () => {
    const res = await owner.download(`/api/months/${monthId}/excel`);
    expect(res.status).toBe(200);
    book = new ExcelJS.Workbook();
    await book.xlsx.load(res.bytes as unknown as ArrayBuffer);
  };

  describe('the Excel', () => {
    beforeAll(download);
    const totals = () => book.getWorksheet('סה"כ שעות')!;
    const row = (place: string) => {
      const t = totals();
      for (let r = 2; r < t.rowCount; r++) if (t.getCell(r, 1).value === place) return r;
      throw new Error(`no totals row for ${place}`);
    };

    it('has the place, regular, then a column per box in the order the boxes were made', () => {
      expect([1, 2, 3, 4, 5].map((c) => totals().getCell(1, c).value)).toEqual([
        'מקום עבודה',
        'רגיל',
        'בוקר',
        '*57',
        "'=Night", // typed by a person: never a formula
      ]);
    });

    it("puts each box's tickets in rows of their own below the green total, which leaves them out", () => {
      const s = book.getWorksheet('חוות גולן')!;
      expect([3, 4, 5, 6, 7].map((r) => s.getCell(r, 1).value)).toEqual([
        'Avi',
        'Dana',
        'סה"כ',
        'Dana בוקר',
        'Avi *57',
      ]);
      expect(s.rowCount).toBe(7); // the Night box has no rows
      expect(s.getCell('AG5').value).toEqual({ formula: 'SUM(AG3:AG4)', result: 780 / 60 });
      expect(s.getCell('AG6').value).toEqual({ formula: 'SUM(B6:AF6)', result: 90 / 60 });
      expect(s.getCell('AG7').value).toEqual({ formula: 'SUM(B7:AF7)', result: 360 / 60 });
      expect(s.getCell('A5').fill).toMatchObject({ fgColor: { argb: 'FFC5E0B4' } }); // still green
      expect(s.getCell('A7').fill).toMatchObject({ fgColor: { argb: 'FFF8CBAD' } }); // a name
      expect(s.getCell('B7').fill).not.toMatchObject({ fgColor: { argb: 'FFC5E0B4' } });
    });

    it('fills the totals: regular from the green total, each box from its own rows only', () => {
      const t = totals();
      const r = row('חוות גולן');
      expect(t.getCell(r, 2).value).toEqual({ formula: "'חוות גולן'!AG5", result: 780 / 60 });
      expect(t.getCell(r, 3).value).toEqual({
        formula: "SUM('חוות גולן'!AG6:AG6)",
        result: 90 / 60,
      });
      expect(t.getCell(r, 4).value).toEqual({
        formula: "SUM('חוות גולן'!AG7:AG7)",
        result: 360 / 60,
      });
      expect(t.getCell(r, 5).value).toBeNull(); // a box with nothing is left empty
    });

    it('gives a place with only *57 tickets a zero total and leaves its other boxes empty', () => {
      const s = book.getWorksheet('בית הדר')!;
      expect(s.getCell('AG3').value).toBe(0);
      expect(s.getCell('A4').value).toBe('Avi *57');
      const t = totals();
      const r = row('בית הדר');
      expect(t.getCell(r, 4).value).toEqual({ formula: "SUM('בית הדר'!AG4:AG4)", result: 1 });
      expect([t.getCell(r, 3).value, t.getCell(r, 5).value]).toEqual([null, null]);
    });

    it('sums each column apart, and every ticket minute is in exactly one column', () => {
      const t = totals();
      const last = t.rowCount;
      // A formula's result of 0 is not written to the file: read back, it has none.
      const sums = [2, 3, 4, 5].map((c) => {
        const v = t.getCell(last, c).value as { result?: number };
        return v.result ?? 0;
      });
      ['B', 'C', 'D', 'E'].forEach((c, i) =>
        expect(t.getCell(last, i + 2).value).toMatchObject({
          formula: `SUM(${c}2:${c}${last - 1})`,
        }),
      );
      expect(sums.map((h) => Math.round(h * 60))).toEqual([780, 90, 420, 0]);
      expect(Math.round(sums.reduce((a, b) => a + b, 0) * 60)).toBe(tickets.minutes);
    });

    it("lists plain names on the names sheet, never a box's heading", () => {
      const names = book.getWorksheet('שמות')!;
      const all: unknown[] = [];
      names.eachRow((r) => all.push(r.getCell(1).value));
      expect(all).toEqual(['Avi', 'Dana']);
    });
  });

  it("notes a ready ticket on a box's list that is not ticked with it, naming every such box", async () => {
    const month = (await owner.send('GET', `/api/months/${monthId}`)).body;
    expect(month.notes.boxUnticked).toHaveLength(2);
    expect(month.notes.boxUnticked).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Avi', place: 'חוות גולן', boxes: ['Morning', '57 rate'] }),
        expect.objectContaining({ name: 'Dana', place: 'חוות גולן', boxes: ['Morning'] }),
      ]),
    );
    expect(month.notes.sameName).toEqual([]);
    expect(month).not.toHaveProperty('morning');
  });

  describe('saving a ticket', () => {
    const body = (version: number, boxId: string | null) => ({
      version,
      values: {
        firstName: 'אבי',
        workplace: 'חוות גולן',
        date: '03/11/26',
        startTime: null,
        endTime: null,
        totalWorked: '05:00',
      },
      workerName: 'Avi',
      boxId,
    });
    const unticked = () =>
      prisma.ticket.findFirstOrThrow({
        where: { workerName: 'Avi', boxId: null, status: { not: 'excluded' } },
      });

    it('keeps the box the person sent, as saved by a person', async () => {
      const t = await unticked();
      const r = await owner.send('PUT', `/api/tickets/${t.id}`, body(t.version, box.rate57));
      expect(r.status).toBe(200);
      expect(await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({
        boxId: box.rate57,
        boxSaved: true,
      });
      expect((await owner.send('GET', `/api/tickets/${t.id}`)).body).toMatchObject({
        boxId: box.rate57,
        boxSaved: true,
      });
      // Unticked again: no box, still saved by a person.
      const again = await owner.send('PUT', `/api/tickets/${t.id}`, body(r.body.version, null));
      expect(again.status).toBe(200);
      expect(await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({
        boxId: null,
        boxSaved: true,
      });
    });

    it('refuses a box removed since the ticket was opened, and changes nothing', async () => {
      const made = await owner.send('POST', '/api/boxes', { name: 'Gone', heading: 'gone' });
      expect(made.status).toBe(201);
      const gone = (made.body as Box[]).find((b) => b.name === 'Gone')!;
      expect((await owner.send('DELETE', `/api/boxes/${gone.id}`)).status).toBe(204);
      const t = await unticked();
      const r = await owner.send('PUT', `/api/tickets/${t.id}`, body(t.version, gone.id));
      expect(r.status).toBe(409);
      expect(r.body.message).toContain('That box was removed');
      expect(await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({
        version: t.version,
        boxId: null,
      });
    });
  });

  describe('the boxes API', () => {
    const boxes = async () => {
      const r = await owner.send('GET', '/api/boxes');
      expect(r.status).toBe(200);
      return r.body as Box[];
    };
    const unknown = '00000000-0000-4000-8000-000000000000';

    it('lists the boxes in the order they were made, with their lists', async () => {
      const all = await boxes();
      expect(all.map((b) => [b.name, b.heading])).toEqual([
        ['Morning', 'בוקר'],
        ['57 rate', '*57'],
        ['Night', '=Night'],
      ]);
      expect(all[0]!.entries).toEqual([
        { name: 'Avi', spellings: ['Golan Farm'] },
        { name: 'Dana', spellings: ['חוות גולן'] },
      ]);
    });

    it('refuses an empty or long name, a fixed Excel heading, and a name or heading taken', async () => {
      const refused = async (name: string, heading: string, says: string) => {
        const r = await owner.send('POST', '/api/boxes', { name, heading });
        expect(r.status, `${name} / ${heading}`).toBe(400);
        expect(JSON.stringify(r.body)).toContain(says);
      };
      await refused(' ', 'x', 'Type the box name.');
      await refused('x'.repeat(31), 'x', 'At most 30 characters.');
      await refused('x', 'y'.repeat(21), 'At most 20 characters.');
      // Fixed headings, also with extra spaces inside or around.
      for (const fixed of ['רגיל', ' סה"כ ', 'סה"כ  שעות', 'מקום עבודה', 'שמות']) {
        await refused('Fixed', fixed, 'The Excel already has a column of that name.');
      }
      await refused('57  RATE', 'x57', 'There is already a box named 57 rate.');
      await refused('Late', '=NIGHT', 'The box Night already has that Excel heading.');
      expect(await boxes()).toHaveLength(3);
    });

    it('holds at most 10 boxes', async () => {
      for (let i = 4; i <= 10; i++) {
        const r = await owner.send('POST', '/api/boxes', { name: `B${i}`, heading: `h${i}` });
        expect(r.status).toBe(201);
      }
      const r = await owner.send('POST', '/api/boxes', { name: 'B11', heading: 'h11' });
      expect(r.status).toBe(400);
      expect(r.body.message).toContain('at most 10 boxes');
      for (const b of (await boxes()).filter((b) => /^B\d+$/.test(b.name))) {
        expect((await owner.send('DELETE', `/api/boxes/${b.id}`)).status).toBe(204);
      }
      expect(await boxes()).toHaveLength(3);
    });

    it('renames a box, but not to another box’s name, and knows no such box', async () => {
      const rename = (id: string, name: string, heading: string) =>
        owner.send('PUT', `/api/boxes/${id}`, { name, heading });
      const r = await rename(box.night, 'Night shift', 'לילה');
      expect(r.status).toBe(200);
      expect((r.body as Box[]).find((b) => b.id === box.night)).toMatchObject({
        name: 'Night shift',
        heading: 'לילה',
      });
      // Its own name again, in other capitals, is fine.
      expect((await rename(box.night, 'NIGHT SHIFT', 'לילה')).status).toBe(200);
      expect((await rename(box.night, 'morning', 'z')).status).toBe(400);
      expect((await rename(unknown, 'a', 'b')).status).toBe(404);
      expect((await rename('nope', 'a', 'b')).status).toBe(400);
    });

    it("replaces a box's list, keeping only counts in the audit trail", async () => {
      const put = async (text: string) => {
        const r = await owner.send('PUT', `/api/boxes/${box.night}/list`, { text });
        expect(r.status).toBe(200);
        return (r.body as Box[]).find((b) => b.id === box.night)!.entries;
      };
      expect(await put('Zebulon = חוות גולן = בית הדר\nZipporah = בית הדר')).toEqual([
        { name: 'Zebulon', spellings: ['חוות גולן', 'בית הדר'] },
        { name: 'Zipporah', spellings: ['בית הדר'] },
      ]);
      expect(await put('Zebulon = בית הדר')).toHaveLength(1);
      const missing = await owner.send('PUT', `/api/boxes/${unknown}/list`, { text: 'A = b' });
      expect(missing.status).toBe(404);
      const audits = await prisma.auditEntry.findMany({
        where: { action: 'replace-box-list', entityId: box.night },
        orderBy: { createdAt: 'asc' },
      });
      expect(audits.map((a) => [a.before, a.after])).toEqual([
        [{ entries: 0 }, { entries: 2 }],
        [{ entries: 2 }, { entries: 1 }],
      ]);
      expect(JSON.stringify(audits)).not.toMatch(/Zebulon|Zipporah/);
      // The other boxes' lists are untouched.
      expect(await prisma.boxEntry.count({ where: { boxId: box.morning } })).toBe(2);
    });

    it('refuses to delete a box a ticket uses, a removed ticket too', async () => {
      const used = await owner.send('DELETE', `/api/boxes/${box.rate57}`);
      expect(used.status).toBe(409);
      expect(used.body.message).toMatch(/\d tickets use the box 57 rate/);
      const made = await owner.send('POST', '/api/boxes', { name: 'Spare', heading: 'sp' });
      const spare = (made.body as Box[]).find((b) => b.name === 'Spare')!;
      const removed = await prisma.ticket.create({
        data: {
          uploadId,
          monthId,
          pageIndex: page++,
          s3KeyPage: `p/${page}.jpg`,
          status: 'excluded',
          excludedReason: 'removed',
          excludedById: ownerId,
          boxId: spare.id,
          boxSaved: true,
        },
      });
      const r = await owner.send('DELETE', `/api/boxes/${spare.id}`);
      expect(r.status).toBe(409);
      expect(r.body.message).toContain('1 ticket uses the box Spare');
      expect(r.body.message).toContain('Untick it on those tickets first, or rename the box');
      await prisma.ticket.delete({ where: { id: removed.id } });
      expect((await owner.send('DELETE', `/api/boxes/${spare.id}`)).status).toBe(204);
      expect((await owner.send('DELETE', `/api/boxes/${spare.id}`)).status).toBe(404);
      const audit = await prisma.auditEntry.findFirstOrThrow({
        where: { action: 'delete-box', entityId: spare.id },
      });
      expect(audit.before).toEqual({ name: 'Spare', heading: 'sp' });
    });

    it('marks the open months changed, so Close asks for a new Excel', async () => {
      const activity = async () =>
        (await prisma.month.findUniqueOrThrow({ where: { id: monthId } })).lastActivityAt.getTime();
      const before = await activity();
      await new Promise((r) => setTimeout(r, 20));
      await owner.send('PUT', `/api/boxes/${box.night}`, { name: 'Night', heading: '=Night' });
      expect(await activity()).toBeGreaterThan(before);
    });
  });

  it('closes only after the files were downloaded since the last change', async () => {
    await prisma.ticket.updateMany({ where: { monthId }, data: { status: 'verified' } });
    const close = () =>
      owner.send('POST', `/api/months/${monthId}/close`, { name: 'November 2026' });
    await owner.download(`/api/months/${monthId}/excel`);
    // The invented tickets have no scans, so the PDF download is recorded as made.
    await prisma.download.create({ data: { monthId, kind: 'pdfs', userId: ownerId } });
    await new Promise((r) => setTimeout(r, 20));
    // A box renamed changes the Excel's columns and rows.
    await owner.send('PUT', `/api/boxes/${box.night}`, { name: 'Night', heading: 'לילה' });
    const refused = await close();
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain('after your last download');
    // A box change is in the Excel only: a new Excel would be enough. But a ticket that left the
    // month for a later one is still in the PDFs too: they must be made again as well.
    const leaving = await prisma.ticket.findFirstOrThrow({
      where: { workerName: 'Dana', boxId: null },
    });
    const moved = await owner.send('PUT', `/api/tickets/${leaving.id}`, {
      version: leaving.version,
      values: {
        firstName: 'דנה',
        workplace: 'חוות גולן',
        date: inTwoDays(),
        startTime: null,
        endTime: null,
        totalWorked: '08:00',
      },
      workerName: 'Dana',
      boxId: null,
    });
    expect(moved.status).toBe(200);
    // Its date (two days ahead, so always after November 2026) is in the future, so it waits with
    // a date in doubt, which alone blocks closing (D69); removed here, so only the files are in
    // question below.
    const doubt = await close();
    expect(doubt.body.message).toContain('a date still to check');
    await prisma.ticket.update({ where: { id: leaving.id }, data: { status: 'excluded' } });
    await new Promise((r) => setTimeout(r, 20));
    await owner.download(`/api/months/${monthId}/excel`);
    expect((await close()).status).toBe(409);
    await prisma.download.create({ data: { monthId, kind: 'pdfs', userId: ownerId } });
    expect((await close()).status).toBe(202);
  });
});
