// Section 10: an extractor error or rate limit is retried with growing waits, at most 5 attempts in
// all. An unusable answer counts as a failed attempt too.
import type { TicketExtractor } from './extractor.ts';

/** A refused key (401) or a malformed request (400) fails the same way every time. */
const PERMANENT = new Set([400, 401, 402, 403, 404]);
export const isPermanent = (e: unknown) => {
  const status = (e as { status?: number } | null)?.status;
  return status !== undefined && PERMANENT.has(status);
};

/**
 * Errors that fail every ticket alike, whatever is on it: a refused key, no permission, a model
 * that is gone, no credit left (which comes as a 400). They stop the whole job, and its tickets
 * wait to be read, instead of sending every one of them to a person to type in.
 */
export const stopsReading = (e: unknown) => {
  const { status, message } = (e ?? {}) as { status?: number; message?: string };
  if (status === 400) return /credit balance/i.test(message ?? '');
  return isPermanent(e);
};

export function withRetries(
  extractor: TicketExtractor,
  opts: { attempts?: number; firstWaitMs?: number } = {},
): TicketExtractor {
  const attempts = opts.attempts ?? 5;
  const firstWaitMs = opts.firstWaitMs ?? 2_000;
  return {
    async extract(input, template, pass) {
      for (let attempt = 1; ; attempt++) {
        try {
          return await extractor.extract(input, template, pass);
        } catch (e) {
          if (attempt >= attempts || isPermanent(e)) throw e;
          await new Promise((r) => setTimeout(r, firstWaitMs * 2 ** (attempt - 1)));
        }
      }
    },
  };
}
