// D79's migration on a database that already holds D66's data: the 57 list and ticks carry over to
// the "57 rate" box, a person's saved choice stays saved, and typed morning hours stop it.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseUrl, testDatabase } from './helpers/test-db.ts';

const D79 = '20261221120000_ticket_boxes';
const apiDir = fileURLToPath(new URL('..', import.meta.url));
const migrations = readdirSync(`${apiDir}prisma/migrations`)
  .filter((m) => /^\d+_/.test(m))
  .sort();
const before = migrations.filter((m) => m < D79);

const file = (m: string) => `${apiDir}prisma/migrations/${m}/migration.sql`;
// Every migration before D79 in one file: one run of Prisma's CLI (seconds each) instead of ten.
const beforeD79 = join(mkdtempSync(join(tmpdir(), 'tally-d79-')), 'before.sql');
writeFileSync(beforeD79, before.map((m) => readFileSync(file(m), 'utf8')).join('\n;\n'));

/** Runs a SQL file on the test database's schema, as `migrate deploy` would. */
async function run(db: ReturnType<typeof testDatabase>, sqlFile: string) {
  const url = `${db.url}${db.url.includes('?') ? '&' : '?'}schema=${db.schema}`;
  await promisify(execFile)(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'db', 'execute', '--file', sqlFile],
    { cwd: apiDir, env: { ...process.env, DATABASE_URL: url, MIGRATE_DATABASE_URL: url } },
  );
}

/** A user, an upload, a month and a place, as D66's schema held them; returns their ids. */
async function seed(db: ReturnType<typeof testDatabase>) {
  const one = async (sql: string) =>
    ((await db.prisma.$queryRawUnsafe(sql)) as { id: string }[])[0]!.id;
  const user = await one(`INSERT INTO "User" ("id", "updatedAt", "email", "passwordHash", "role")
    VALUES (gen_random_uuid(), now(), 'owner@example.com', 'x', 'admin') RETURNING "id"`);
  const upload = await one(`INSERT INTO "Upload"
    ("id", "updatedAt", "uploadedById", "originalFilename", "sha256", "mime")
    VALUES (gen_random_uuid(), now(), '${user}', 'a.pdf', 'm', 'application/pdf') RETURNING "id"`);
  const month = await one(`INSERT INTO "Month" ("id", "updatedAt", "year", "month")
    VALUES (gen_random_uuid(), now(), 2026, 11) RETURNING "id"`);
  const group = await one(`INSERT INTO "WorkplaceGroup"
    ("id", "updatedAt", "monthId", "displayName", "normalisedName")
    VALUES (gen_random_uuid(), now(), '${month}', 'חוות גולן', 'חוות גולן') RETURNING "id"`);
  return { upload, month, group };
}

describe.skipIf(!databaseUrl)('the ticket boxes migration (D79)', () => {
  const db = testDatabase();
  const refusing = testDatabase();
  const tickets: Record<string, string> = {};

  beforeAll(async () => {
    expect(migrations.at(-1)).toBe(D79);
    for (const d of [db, refusing]) await d.prisma.$executeRawUnsafe(`CREATE SCHEMA "${d.schema}"`);
    await Promise.all([run(db, beforeD79), run(refusing, beforeD79)]);
    const { upload } = await seed(db);
    for (const [i, rate57] of (['true', 'false', 'NULL'] as const).entries()) {
      tickets[rate57] = (
        (await db.prisma.$queryRawUnsafe(`INSERT INTO "Ticket"
          ("id", "updatedAt", "uploadId", "pageIndex", "s3KeyPage", "rate57")
          VALUES (gen_random_uuid(), now(), '${upload}', ${i}, 'p/${i}.jpg', ${rate57})
          RETURNING "id"`)) as { id: string }[]
      )[0]!.id;
    }
    await db.prisma.$executeRawUnsafe(`INSERT INTO "ListEntry"
      ("id", "updatedAt", "kind", "name", "spellings") VALUES
      (gen_random_uuid(), now(), 'rate57', 'Avi', ARRAY['חוות גולן', 'בית הדר']),
      (gen_random_uuid(), now(), 'rate57', 'Dana', ARRAY['חוות גולן']),
      (gen_random_uuid(), now(), 'workplace', 'חוות גולן', ARRAY['Golan Farm'])`);
    await run(db, file(D79));
  }, 300_000);

  afterAll(async () => {
    await Promise.all([db.drop(), refusing.drop()]);
  });

  it('makes Morning, then 57 rate, the 57 list its list', async () => {
    const boxes = await db.prisma.ticketBox.findMany({
      orderBy: { createdAt: 'asc' },
      include: { entries: { orderBy: { name: 'asc' } } },
    });
    expect(boxes.map((b) => [b.name, b.heading])).toEqual([
      ['Morning', 'בוקר'],
      ['57 rate', '*57'],
    ]);
    expect(boxes[0]!.entries).toEqual([]);
    expect(boxes[1]!.entries.map((e) => [e.name, e.spellings])).toEqual([
      ['Avi', ['חוות גולן', 'בית הדר']],
      ['Dana', ['חוות גולן']],
    ]);
    // The other lists stay as they were.
    const lists = await db.prisma.listEntry.findMany();
    expect(lists.map((l) => [l.kind, l.name])).toEqual([['workplace', 'חוות גולן']]);
  });

  it('moves a ticked ticket to the 57 box, and keeps whether a person saved the choice', async () => {
    const box57 = await db.prisma.ticketBox.findFirstOrThrow({ where: { heading: '*57' } });
    const get = (id: string) =>
      db.prisma.ticket.findUniqueOrThrow({
        where: { id },
        select: { boxId: true, boxSaved: true },
      });
    expect(await get(tickets.true!)).toEqual({ boxId: box57.id, boxSaved: true });
    expect(await get(tickets.false!)).toEqual({ boxId: null, boxSaved: true });
    expect(await get(tickets.NULL!)).toEqual({ boxId: null, boxSaved: false });
  });

  it('leaves the schema as the app expects it: no rate57, no morning hours', async () => {
    const columns = await db.prisma.$queryRawUnsafe<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = '${db.schema}' AND table_name = 'Ticket'`,
    );
    expect(columns.map((c) => c.column_name)).not.toContain('rate57');
    const tables = await db.prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = '${db.schema}'`,
    );
    expect(tables.map((t) => t.table_name)).not.toContain('MorningHours');
    const kinds = await db.prisma.$queryRawUnsafe<{ k: string }[]>(
      `SELECT unnest(enum_range(NULL::"ListKind"))::text AS k`,
    );
    expect(kinds.map((k) => k.k)).toEqual(['workplace', 'name']);
  });

  it('refuses, changing nothing, while typed morning hours exist', async () => {
    const { month, group } = await seed(refusing);
    await refusing.prisma.$executeRawUnsafe(`INSERT INTO "MorningHours"
      ("id", "updatedAt", "monthId", "workplaceGroupId", "minutes")
      VALUES (gen_random_uuid(), now(), '${month}', '${group}', 120)`);
    await refusing.prisma.$executeRawUnsafe(`INSERT INTO "ListEntry"
      ("id", "updatedAt", "kind", "name", "spellings")
      VALUES (gen_random_uuid(), now(), 'rate57', 'Avi', ARRAY['חוות גולן'])`);
    await expect(run(refusing, file(D79))).rejects.toThrow(/Typed morning hours exist/);
    const left = await refusing.prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT (SELECT count(*) FROM "MorningHours")::int
            + (SELECT count(*) FROM "ListEntry" WHERE "kind" = 'rate57')::int AS n`,
    );
    expect(left[0]!.n).toBe(2);
    const tables = await refusing.prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = '${refusing.schema}'`,
    );
    expect(tables.map((t) => t.table_name)).not.toContain('TicketBox');
  });
});
