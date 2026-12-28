// The background worker (MODE=worker): the same app, taking jobs from the queue instead of
// answering requests.
import { type INestApplicationContext, Logger } from '@nestjs/common';
import { AGENCY_TIME_ZONE, type ReadSpeed } from '@tally/shared';
import { type Job, PgBoss } from 'pg-boss';
import { PrismaClient } from './generated/prisma/client.ts';
import { Purger } from './months/purge.ts';
import { reportError, safeError } from './observability.ts';
import {
  CHECK_MONTHS,
  CHECK_UPLOADS,
  PURGE_MONTH,
  READ_UPLOAD,
  RETRY_LIMIT,
  SPLIT_UPLOAD,
} from './queue.ts';
import { Reader } from './reading/reader.ts';
import { Splitter } from './uploads/splitter.ts';

const log = new Logger('Worker');

/**
 * A job's handler. A failure is logged with the job's ids and the error's safe parts, reported on
 * the last attempt only, and passed on to pg-boss without its text, which pg-boss would keep in its
 * own table (D59).
 */
export function job<T extends { uploadId?: string; monthId?: string }>(
  queue: string,
  run: (data: T, lastAttempt: boolean) => Promise<unknown>,
) {
  return async ([j]: Job<T>[]) => {
    const lastAttempt = j!.retryCount >= RETRY_LIMIT;
    try {
      return await run(j!.data, lastAttempt);
    } catch (e) {
      const safe = safeError(e);
      const { uploadId, monthId } = j!.data ?? {};
      const ids = { queue, jobId: j!.id, uploadId, monthId, attempt: j!.retryCount + 1 };
      log[lastAttempt ? 'error' : 'warn']({ msg: 'job failed', ...ids, ...safe });
      if (lastAttempt) reportError(e, { queue, jobId: j!.id });
      // No `cause`: pg-boss would store the original error's text with it.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`${queue} failed: ${safe.code ?? safe.error}`);
    }
  };
}

const running = new Map<string, Promise<unknown>>();
/**
 * One job at a time per upload in this worker. After the laptop sleeps, pg-boss takes a job for
 * dead and starts it again while the first is still running: the second waits, then finds the work
 * done, instead of reading (and paying for) the same tickets at the same time.
 */
export async function alone<T>(key: string, run: () => Promise<T>): Promise<T> {
  while (running.has(key)) await running.get(key)!.catch(() => undefined);
  const mine = run().finally(() => running.delete(key));
  running.set(key, mine);
  return mine;
}

/**
 * An upload whose job is gone (out of retries after an outage, a refused key or no credit) is
 * queued again: its tickets would otherwise wait forever, and no month could close. Answers
 * already paid for are kept, so nothing is read twice.
 */
export async function resumeUploads(prisma: PrismaClient, boss: PgBoss) {
  const waiting = await prisma.upload.findMany({
    where: {
      OR: [{ s3KeyOriginal: { not: null } }, { tickets: { some: { status: 'processing' } } }],
    },
    select: { id: true, s3KeyOriginal: true },
  });
  for (const { id: uploadId, s3KeyOriginal } of waiting) {
    const queue = s3KeyOriginal ? SPLIT_UPLOAD : READ_UPLOAD;
    const jobs = await boss.findJobs(queue, { data: { uploadId } });
    if (jobs.some((j) => ['created', 'retry', 'active'].includes(j.state))) continue;
    log.warn({ msg: 'upload queued again', queue, uploadId });
    await boss.send(queue, { uploadId });
  }
}

export async function startWorker(app: INestApplicationContext) {
  const boss = app.get(PgBoss);
  const splitter = app.get(Splitter);
  const reader = app.get(Reader);
  await boss.work<{ uploadId: string }>(
    SPLIT_UPLOAD,
    { localConcurrency: 2 },
    job(SPLIT_UPLOAD, (d, lastAttempt) =>
      alone(d.uploadId, () => splitter.split(d.uploadId, { lastAttempt })),
    ),
  );
  // Several uploads at once: one in batch mode mostly waits, and must not hold up the next.
  await boss.work<{ uploadId: string; speed?: ReadSpeed }>(
    READ_UPLOAD,
    { localConcurrency: 4 },
    job(READ_UPLOAD, (d) => alone(d.uploadId, () => reader.read(d.uploadId, d.speed))),
  );
  const purger = app.get(Purger);
  await boss.work<{ monthId: string }>(
    PURGE_MONTH,
    job(PURGE_MONTH, (d) => purger.purge(d.monthId)),
  );
  await boss.work(
    CHECK_MONTHS,
    job(CHECK_MONTHS, () => purger.check()),
  );
  // Every night in Israel time (6.1), and once now: a purge cut short by a restart is finished.
  await boss.schedule(CHECK_MONTHS, '0 3 * * *', null, { tz: AGENCY_TIME_ZONE });
  await boss.send(CHECK_MONTHS);
  await boss.work(
    CHECK_UPLOADS,
    job(CHECK_UPLOADS, () => resumeUploads(app.get(PrismaClient), boss)),
  );
  await boss.schedule(CHECK_UPLOADS, '0 * * * *');
  await boss.send(CHECK_UPLOADS);
}
