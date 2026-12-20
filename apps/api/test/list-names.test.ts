// D78: every place shows by its workplace-list name (the first Hebrew spelling on its line), in the
// Excel's sheets and totals, the removed sheet, the workplace PDFs, the month page and the morning
// hours. A place first written another way ("Zoot") takes the list's name, and two places the list
// gives one name are asked about. Names here are invented.
import type { INestApplication } from '@nestjs/common';
import { imageToJpeg, pdfToImages } from '@tally/shared/imaging';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { monthOf } from '../src/months/months.service.ts';
import { Organiser, mergeOnList, placeNamer } from '../src/months/organiser.ts';
import { createAdmin } from '../src/users/create-admin.ts';
import { Browser } from './helpers/browser.ts';
import { testApp } from './helpers/test-app.ts';
import { databaseUrl, testDatabase } from './helpers/test-db.ts';
import { storageConfigured, testStorage } from './helpers/test-storage.ts';

const OWNER = { email: 'owner@example.com', password: 'owner password 1' };
const MONTH = 'נובמבר 2026';
const DAY = new Date('2026-11-13');

const entry = (id: string, name: string, spellings: string[] = []) => ({ id, name, spellings });
const namer = (entries: { name: string; spellings: string[] }[]) =>
  placeNamer({ listEntry: { findMany: async () => entries } } as never);

describe('placeNamer', () => {
  it('names a place by its entry, whatever spelling, capitals or final letters it was written with', async () => {
    const named = await namer([entry('1', 'קנטה', ['Zoot', 'canta', 'זוט']), entry('2', 'שלום')]);
    for (const s of ['Zoot', ' ZOOT ', 'canta', 'זוט', 'קנטה']) expect(named(s)).toBe('קנטה');
    expect(named('שלומ')).toBe('שלום'); // a final mem written as a plain one
  });

  it('leaves a place not on the list, or a spelling two entries share, as written', async () => {
    const named = await namer([entry('1', 'קנטה', ['Zoot']), entry('2', 'זוט', ['zoot'])]);
    expect(named('Zoot')).toBe('Zoot');
    expect(named('Golan Farm')).toBe('Golan Farm');
    expect(named('קנטה')).toBe('קנטה');
    // An entry's own name used as another entry's spelling is shared too.
    const twice = await namer([entry('1', 'א'), entry('2', 'ב', ['א'])]);
    expect(twice('א')).toBe('א');
  });
});

describe('mergeOnList', () => {
  it('names a new entry by the Hebrew side, whichever side is kept', () => {
    expect(mergeOnList('Golan Farm', 'חוות גולן', [])).toEqual({
      name: 'חוות גולן',
      create: { name: 'חוות גולן', spellings: ['Golan Farm'] },
    });
    expect(mergeOnList('חוות גולן', 'Golan Farm', [])).toEqual({
      name: 'חוות גולן',
      create: { name: 'חוות גולן', spellings: ['Golan Farm'] },
    });
    expect(mergeOnList('Zoot', 'Zoota', [])).toEqual({
      name: 'Zoot',
      create: { name: 'Zoot', spellings: ['Zoota'] },
    });
  });

  it('adds the missing name to the entry holding either one, and the place takes its name', () => {
    const list = [entry('e1', 'קנטה', ['Zoot'])];
    expect(mergeOnList('ZOOT', 'Zoota', list)).toEqual({
      name: 'קנטה',
      add: { id: 'e1', spelling: 'Zoota' },
    });
    expect(mergeOnList('Zoota', 'zoot', list)).toEqual({
      name: 'קנטה',
      add: { id: 'e1', spelling: 'Zoota' },
    });
  });

  it('counts a spelling on two lines as on none, and names the place as it will show', () => {
    const list = [entry('e1', 'הדר', ['Hadar']), entry('e2', 'בית הדר', ['Hadar'])];
    // A name on two lines is left alone, and no third "Hadar" line is added: the place keeps
    // its written name until a person fixes the list.
    expect(mergeOnList('Hadar', 'Hadr', list)).toEqual({ name: 'Hadar' });
    expect(mergeOnList('Hadr', 'Hadar', list)).toEqual({ name: 'Hadr' });
  });

  it('changes nothing when both names are on the list already', () => {
    const list = [entry('e1', 'קנטה', ['Zoot']), entry('e2', 'בית הדר')];
    expect(mergeOnList('Zoot', 'בית הדר', list)).toEqual({ name: 'קנטה' });
    expect(mergeOnList('בית הדר', 'Zoot', list)).toEqual({ name: 'בית הדר' });
  });
});

describe.skipIf(!databaseUrl || !storageConfigured)('places by their list name (D78)', () => {
  const db = testDatabase();
  const prisma = db.prisma;
  const files = testStorage();
  let app: INestApplication;
  let owner: Browser;
  let organiser: Organiser;
  let monthId: string;
  let uploadId: string;
  let ownerId: string;
  let page = 0;
  let scan: Buffer;

  beforeAll(async () => {
    await Promise.all([db.migrate(), files.create()]);
    await createAdmin(prisma, OWNER.email, OWNER.password);
    ownerId = (await prisma.user.findFirstOrThrow()).id;
    let base: string;
    ({ app, base } = await testApp(db, { storage: files.storage }));
    organiser = app.get(Organiser);
    owner = new Browser(base);
    await owner.login(OWNER.email, OWNER.password);
    const doc = await PDFDocument.create();
    doc.addPage([200, 150]);
    const [image] = await pdfToImages(Buffer.from(await doc.save()));
    scan = await imageToJpeg(image!);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([db.drop(), files.drop()]);
  });

  beforeEach(async () => {
    await prisma.morningHours.deleteMany();
    await prisma.upload.deleteMany();
    await prisma.workplaceGroup.deleteMany();
    await prisma.listEntry.deleteMany();
    monthId = (await monthOf(prisma, DAY)).id;
    uploadId = (
      await prisma.upload.create({
        data: {
          uploadedById: ownerId,
          originalFilename: 'a.pdf',
          sha256: `s${Math.random()}`,
          mime: 'application/pdf',
        },
      })
    ).id;
  });

  /** A ready ticket, as reading stored it (before any list change), each on a scan of its own. */
  const ticket = async (
    workplaceRaw: string | null,
    workerName = 'Kwame',
    extra: Record<string, unknown> = {},
  ) => {
    const key = `pages/list-names/${++page}.jpg`;
    await files.storage.put(key, scan, 'image/jpeg');
    return prisma.ticket.create({
      data: {
        uploadId,
        monthId,
        pageIndex: page,
        s3KeyPage: key,
        workplaceRaw,
        workerName,
        firstName: workerName,
        shiftDate: new Date(DAY.getTime() + (page % 5) * 86_400_000),
        startMinutes: 480,
        endMinutes: 720,
        totalMinutes: 240,
        status: 'verified',
        verifiedHow: 'auto',
        ...extra,
      },
    });
  };
  const putList = async (text: string) => {
    const res = await owner.send('PUT', '/api/lists/workplace', { text });
    expect(res.status).toBe(200);
    return res.body as { name: string; spellings: string[] }[];
  };
  const month = async () => (await owner.send('GET', `/api/months/${monthId}`)).body;
  const openSimilar = () =>
    prisma.flag.findMany({
      where: { code: 'WORKPLACE_SIMILAR', resolvedAt: null, ticket: { monthId } },
    });
  const excel = async () => {
    const res = await owner.download(`/api/months/${monthId}/excel`);
    expect(res.status).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.bytes as unknown as ArrayBuffer);
    const totals = book.getWorksheet('סה"כ שעות')!;
    const rows = Array.from({ length: totals.rowCount - 2 }, (_, i) => totals.getRow(i + 2));
    return {
      book,
      places: book.worksheets.map((w) => w.name).slice(1, -2),
      totals: rows.map((r) => ({
        place: r.getCell(1).value,
        regular: (r.getCell(2).value as { formula?: string } | null)?.formula ?? null,
        morning: r.getCell(3).value,
      })),
      workers: (sheet: string) => {
        const s = book.getWorksheet(sheet)!;
        const out: unknown[] = [];
        for (let r = 3; s.getCell(r, 1).value !== 'סה"כ'; r++) out.push(s.getCell(r, 1).value);
        return out;
      },
    };
  };
  /** The workplace PDFs in the ZIP, in order: our ZIP stores files as they are, so read its headers. */
  const zipped = async () => {
    const res = await owner.download(`/api/months/${monthId}/pdfs`);
    expect(res.status).toBe(200);
    const b = res.bytes;
    const out: { name: string; pages: number }[] = [];
    for (let o = 0; b.readUInt32LE(o) === 0x04034b50;) {
      const [size, n] = [b.readUInt32LE(o + 18), b.readUInt16LE(o + 26)];
      const data = b.subarray(o + 30 + n, o + 30 + n + size);
      const pages = (await PDFDocument.load(data)).getPageCount();
      out.push({ name: b.toString('utf8', o + 30, o + 30 + n), pages });
      o += 30 + n + size;
    }
    return out;
  };
  const groupOf = async (ticketId: string) =>
    (await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).workplaceGroupId!;

  it('shows an English-named place by its list name everywhere; one not on the list as written', async () => {
    await putList('קנטה = Zoot');
    await ticket('Zoot');
    await ticket('Golan Farm', 'Dana');
    await organiser.organise(monthId);

    const x = await excel();
    expect([...x.places].sort()).toEqual(['Golan Farm', 'קנטה']);
    expect(x.totals.map((t) => t.place)).toEqual(x.places);
    expect(x.workers('קנטה')).toEqual(['Kwame']);
    const zip = await zipped();
    expect(zip.map((f) => f.name)).toEqual(x.places.map((p) => `${p} ${MONTH}.pdf`));
    expect((await month()).workplaces.map((w: { name: string }) => w.name)).toEqual(x.places);
    expect(await openSimilar()).toHaveLength(0);
  });

  it('renames a place on the next download after the list is edited mid-month', async () => {
    await ticket('Zoot');
    await organiser.organise(monthId);
    expect((await excel()).places).toEqual(['Zoot']);
    await putList('קנטה = Zoot');
    const x = await excel();
    expect(x.places).toEqual(['קנטה']);
    expect(x.totals.map((t) => t.place)).toEqual(['קנטה']);
    expect((await zipped()).map((f) => f.name)).toEqual([`קנטה ${MONTH}.pdf`]);
    expect(await openSimilar()).toHaveLength(0); // one place: nothing to ask
  });

  /** "Zoot" and "קנטה", two places until the list says קנטה = Zoot. */
  async function twoPlacesOneName() {
    const zoot = await ticket('Zoot', 'Kwame');
    const canta = [await ticket('קנטה', 'Dana'), await ticket('קנטה', 'Dana')];
    await organiser.organise(monthId);
    expect(await openSimilar()).toHaveLength(0); // not similar spellings
    await putList('קנטה = Zoot');
    const [q] = (await month()).questions;
    return { zoot, canta, q, gz: await groupOf(zoot.id), gc: await groupOf(canta[0]!.id) };
  }

  it('asks, right after the list is saved, about two places it gives one name; their tickets wait', async () => {
    const { zoot, canta, q, gz, gc } = await twoPlacesOneName();
    const flags = await openSimilar();
    expect(flags.map((f) => f.ticketId).sort()).toEqual(
      [zoot.id, ...canta.map((t) => t.id)].sort(),
    );
    for (const t of [zoot, ...canta]) {
      expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).status).toBe(
        'needs_review',
      );
    }
    expect(q.groups.map((g: { id: string }) => g.id).sort()).toEqual([gz, gc].sort());
    for (const g of q.groups) expect(g).toMatchObject({ name: 'קנטה', keeps: 'קנטה' });
    // No file with two sheets of one name: neither place is ready until the question is answered.
    expect((await excel()).places).toEqual([]);
    expect(await zipped()).toEqual([]);
  });

  it('"same place" makes one sheet and one PDF, named by the list, and leaves the list as it was', async () => {
    const { q, gz } = await twoPlacesOneName();
    const res = await owner.send('POST', `/api/flags/${q.flagId}/resolve`, {
      decision: 'same_place',
      keepGroupId: gz,
    });
    expect(res.status).toBe(204);
    const x = await excel();
    expect(x.places).toEqual(['קנטה']);
    expect(x.totals.map((t) => t.place)).toEqual(['קנטה']);
    expect(x.workers('קנטה')).toEqual(['Dana', 'Kwame']);
    expect(await zipped()).toEqual([{ name: `קנטה ${MONTH}.pdf`, pages: 3 }]);
    expect(
      await prisma.listEntry.findMany({
        where: { kind: 'workplace' },
        select: { name: true, spellings: true },
      }),
    ).toEqual([{ name: 'קנטה', spellings: ['Zoot'] }]);
  });

  it('"different place" keeps two, numbered alike in the Excel and the ZIP (the older first)', async () => {
    const { q } = await twoPlacesOneName();
    const res = await owner.send('POST', `/api/flags/${q.flagId}/resolve`, {
      decision: 'different_place',
    });
    expect(res.status).toBe(204);
    const x = await excel();
    expect(x.places).toEqual(['קנטה', 'קנטה (2)']);
    expect(x.workers('קנטה')).toEqual(['Kwame']); // "Zoot", made first
    expect(x.workers('קנטה (2)')).toEqual(['Dana']);
    expect(x.totals.map((t) => t.regular)).toEqual(["'קנטה'!AG4", "'קנטה (2)'!AG4"]);
    // The totals rows are told apart as the sheets are.
    expect(x.totals.map((t) => t.place)).toEqual(['קנטה', 'קנטה (2)']);
    expect(await zipped()).toEqual([
      { name: `קנטה ${MONTH}.pdf`, pages: 1 },
      { name: `קנטה ${MONTH} (2).pdf`, pages: 2 },
    ]);
    // Not asked again on the next organise or list save.
    await putList('קנטה = Zoot');
    expect(await openSimilar()).toHaveLength(0);
  });

  it('names a place by the first Hebrew spelling on its line', async () => {
    expect(await putList('zoot = canta = קנטה = זוט')).toEqual([
      { name: 'קנטה', spellings: ['zoot', 'canta', 'זוט'] },
    ]);
    await ticket('canta');
    await organiser.organise(monthId);
    expect((await excel()).places).toEqual(['קנטה']);
  });

  it('leaves a place written with a spelling two list entries share as written', async () => {
    await putList('קנטה = Zoot\nזוט = Zoot');
    await ticket('Zoot');
    await organiser.organise(monthId);
    expect((await excel()).places).toEqual(['Zoot']);
    expect((await month()).workplaces[0].name).toBe('Zoot');
  });

  it('puts morning hours typed for the list name, or a spelling, into the place first written in English', async () => {
    await ticket('Zoot');
    await organiser.organise(monthId);
    await putList('קנטה = Zoot');
    const path = `/api/months/${monthId}/morning`;
    expect((await owner.send('POST', path, { place: 'קנטה', hours: '2' })).status).toBe(204);
    expect((await owner.send('POST', path, { place: 'ZOOT', hours: '1' })).status).toBe(204);
    expect(await prisma.workplaceGroup.count({ where: { monthId } })).toBe(1);
    const m = await month();
    expect(m.morning.map((e: { place: string }) => e.place)).toEqual(['קנטה', 'קנטה']);
    const x = await excel();
    expect(x.totals).toHaveLength(1);
    expect(x.totals[0]).toMatchObject({ place: 'קנטה', morning: 3 });
  });

  it('asks about a place holding only morning hours that the list gives the name of another', async () => {
    await ticket('Zoot');
    await organiser.organise(monthId);
    const path = `/api/months/${monthId}/morning`;
    // Typed before the list knew קנטה: a place of its own, with no tickets.
    expect((await owner.send('POST', path, { place: 'קנטה', hours: '2' })).status).toBe(204);
    await putList('קנטה = Zoot');
    const [flag] = await openSimilar();
    expect(flag).toBeDefined();
    const card = (await month()).questions[0];
    expect(card.groups.map((g: { tickets: number }) => g.tickets).sort()).toEqual([0, 1]);
    const resolved = await owner.send('POST', `/api/flags/${flag!.id}/resolve`, {
      decision: 'same_place',
      keepGroupId: card.groups[0].id,
    });
    expect(resolved.status).toBe(204);
    // One place now: more morning hours join it, and the totals sheet has one row.
    expect((await owner.send('POST', path, { place: 'קנטה', hours: '1' })).status).toBe(204);
    const x = await excel();
    expect(x.totals).toHaveLength(1);
    expect(x.totals[0]).toMatchObject({ place: 'קנטה', morning: 3 });
  });

  it('lists removed tickets under the list name', async () => {
    const kept = await ticket('Zoot');
    await organiser.organise(monthId);
    const removed = { status: 'excluded' as const, excludedById: ownerId, verifiedHow: null };
    await ticket('Zoot', 'Dana', {
      ...removed,
      excludedReason: 'removed',
      workplaceGroupId: await groupOf(kept.id),
    });
    await ticket('zoot', 'Noa', { ...removed, excludedReason: 'removed' }); // never grouped
    await putList('קנטה = Zoot');
    const sheet = (await excel()).book.getWorksheet('לא נכללו')!;
    expect([2, 3].map((r) => sheet.getCell(r, 1).value)).toEqual(['קנטה', 'קנטה']);
  });

  describe('two ready places the list gives one name, before anyone is asked', () => {
    /** "Zoot" and "קנטה", both ready, then a list entry joins them with no organise after it. */
    async function unasked() {
      await ticket('Zoot', 'Kwame');
      await ticket('קנטה', 'Dana');
      await organiser.organise(monthId);
      await prisma.listEntry.create({
        data: { kind: 'workplace', name: 'קנטה', spellings: ['Zoot'] },
      });
    }
    const refused = async (path: string) => {
      const res = await owner.send('GET', `/api/months/${monthId}/${path}`);
      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Two workplaces are now both named קנטה');
    };
    const answer = async (body: Record<string, unknown>) => {
      await organiser.organise(monthId);
      const [q] = (await month()).questions;
      const keepGroupId = body.decision === 'same_place' ? q.groups[0].id : undefined;
      const res = await owner.send('POST', `/api/flags/${q.flagId}/resolve`, {
        ...body,
        keepGroupId,
      });
      expect(res.status).toBe(204);
    };

    it('refuses the Excel and the PDFs until a person answers', async () => {
      await unasked();
      await refused('excel');
      await refused('pdfs');
    });

    it('makes two sheets after "different place"', async () => {
      await unasked();
      await answer({ decision: 'different_place' });
      expect((await excel()).places).toEqual(['קנטה', 'קנטה (2)']);
      expect((await zipped()).map((f) => f.name)).toEqual([
        `קנטה ${MONTH}.pdf`,
        `קנטה ${MONTH} (2).pdf`,
      ]);
    });

    it('makes one sheet after "same place"', async () => {
      await unasked();
      await answer({ decision: 'same_place' });
      const x = await excel();
      expect(x.places).toEqual(['קנטה']);
      expect(x.workers('קנטה')).toEqual(['Dana', 'Kwame']);
    });
  });

  it('refuses morning hours for a name two places show; one place with it takes them', async () => {
    const { q } = await twoPlacesOneName();
    await owner.send('POST', `/api/flags/${q.flagId}/resolve`, { decision: 'different_place' });
    const path = `/api/months/${monthId}/morning`;
    const res = await owner.send('POST', path, { place: 'קנטה', hours: '2' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('both named קנטה');
    expect(await prisma.morningHours.count()).toBe(0);
    expect(await prisma.workplaceGroup.count({ where: { monthId } })).toBe(2);
  });

  it('asks in every open month after a "same place" adds a spelling to the list', async () => {
    // November: "Zoot" and "קנטה", two places, nothing to ask yet.
    await ticket('Zoot', 'Kwame');
    await ticket('קנטה', 'Dana');
    await organiser.organise(monthId);
    await putList('קנטה = Zoota');
    expect(await openSimilar()).toHaveLength(0);
    // December: "Zoota" and "Zoot", one place kept as "Zoota": "Zoot" joins the קנטה line.
    const dec = (await monthOf(prisma, new Date('2026-12-05'))).id;
    const inDec = { monthId: dec, shiftDate: new Date('2026-12-05') };
    await ticket('Zoota', 'Noa', inDec);
    const z = await ticket('Zoot', 'Avi', inDec);
    await organiser.organise(dec);
    const flag = await prisma.flag.findFirstOrThrow({
      where: { ticketId: z.id, code: 'WORKPLACE_SIMILAR', resolvedAt: null },
    });
    const zoota = (
      await prisma.workplaceGroup.findFirstOrThrow({
        where: { monthId: dec, displayName: 'Zoota' },
      })
    ).id;
    const res = await owner.send('POST', `/api/flags/${flag.id}/resolve`, {
      decision: 'same_place',
      keepGroupId: zoota,
    });
    expect(res.status).toBe(204);
    expect(
      (await prisma.listEntry.findFirstOrThrow({ where: { name: 'קנטה' } })).spellings.sort(),
    ).toEqual(['Zoot', 'Zoota']);
    // November is asked about its two places, now both named קנטה.
    const [q] = (await month()).questions;
    expect(q.groups.map((g: { name: string }) => g.name)).toEqual(['קנטה', 'קנטה']);
    expect(await openSimilar()).toHaveLength(2);
  });

  describe('the name each answer keeps', () => {
    const keeps = async () =>
      Object.fromEntries(
        (await month()).questions[0].groups.map((g: { name: string; keeps: string }) => [
          g.name,
          g.keeps,
        ]),
      );

    it('both unlisted, English and Hebrew: the Hebrew name either way', async () => {
      await ticket('Golan Farm');
      await ticket('Golan Farm גולן', 'Dana');
      await organiser.organise(monthId);
      expect(await keeps()).toEqual({
        'Golan Farm': 'Golan Farm גולן',
        'Golan Farm גולן': 'Golan Farm גולן',
      });
    });

    it('one on the list: its list name either way', async () => {
      await putList('בית הדר');
      await ticket('בית הדר');
      await ticket('בית הדרים', 'Dana');
      await organiser.organise(monthId);
      expect(await keeps()).toEqual({ 'בית הדר': 'בית הדר', 'בית הדרים': 'בית הדר' });
    });

    it('both unlisted, one script: each its own name', async () => {
      await ticket('בית הדר');
      await ticket('בית הדרים', 'Dana');
      await organiser.organise(monthId);
      expect(await keeps()).toEqual({ 'בית הדר': 'בית הדר', 'בית הדרים': 'בית הדרים' });
    });

    it('is the name the place really shows after "same place"', async () => {
      // "Zoot" is shared by two entries, so it shows as written; "Zoota" is on no list.
      await putList('קנטה = Zoot\nזוט = Zoot');
      const t = await ticket('Zoot');
      await ticket('Zoota', 'Dana');
      await organiser.organise(monthId);
      const [q] = (await month()).questions;
      const side = q.groups.find((g: { name: string }) => g.name === 'Zoot');
      expect(side.id).toBe(await groupOf(t.id));
      await owner.send('POST', `/api/flags/${q.flagId}/resolve`, {
        decision: 'same_place',
        keepGroupId: side.id,
      });
      expect((await month()).workplaces.map((w: { name: string }) => w.name)).toEqual([side.keeps]);
    });
  });
});
