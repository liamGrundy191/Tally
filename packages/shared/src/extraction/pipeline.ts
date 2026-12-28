// Steps 4–6 of plan section 4 for one upload: every ticket is read by passes A and B, pass C
// where they could not settle a field (D27), then unclear names get a second look with the
// upload's clear names (D28). The same code serves the Phase 0 runner and, later, the worker.
import type { ExtractionResult, Flag } from '../rules/schemas.ts';
import {
  type CheckedTicket,
  type RuleSettings,
  batchNameCandidates,
  checkExtraction,
  trustedName,
  unclearFields,
  withRetriedName,
} from '../rules/ticket.ts';
import type { TicketTemplate } from '../templates/v1.ts';
import type { ExtractionInput, ExtractionPass, TicketExtractor, Usage } from './extractor.ts';
import { stopsReading } from './retry.ts';

export interface BatchItem {
  /** The prepared ticket; lists are taken from the batch options. */
  input: ExtractionInput;
  /** Flags from image preparation (MARKERS_NOT_FOUND, IMAGE_BLURRY, IMAGE_DARK). */
  imageFlags: Flag[];
}

export interface ReadTicket {
  id: string;
  /** The checked ticket, including image flags; null when reading failed. */
  checked: CheckedTicket | null;
  /** Why reading failed; the ticket then needs manual entry. */
  error: string | null;
  reads: { A?: ExtractionResult; B?: ExtractionResult; C?: ExtractionResult };
  /** Set when the name got a second look with names from the batch. */
  secondLook: { candidates: string[]; settled: boolean } | null;
}

export interface BatchOptions {
  extractor: TicketExtractor;
  template: TicketTemplate;
  settings: RuleSettings;
  knownWorkplaces?: readonly string[];
  /** The place each workplace spelling belongs to (D73); only for checking, never sent to the model. */
  placeOf?: ReadonlyMap<string, string>;
  knownNames?: readonly string[];
  /** Tickets read at the same time (plan: worker concurrency 4; batch mode: all of them). */
  concurrency?: number;
  /** Called after every model call, for cost tracking. */
  onRead?: (pass: ExtractionPass, usage: Usage) => void;
  /** Checked before every ticket and every second look; false stops spending. */
  canSpend?: () => boolean;
  onTicketDone?: (done: number, total: number) => void;
}

const message = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

export async function readBatch(items: readonly BatchItem[], opts: BatchOptions) {
  const knownWorkplaces = opts.knownWorkplaces ?? [];
  const knownNames = opts.knownNames ?? [];
  const concurrency = opts.concurrency ?? 4;
  const read = async (input: ExtractionInput, pass: ExtractionPass) => {
    let r;
    try {
      r = await opts.extractor.extract(input, opts.template, pass);
    } catch (error) {
      // A failed answer can still have cost money (e.g. cut off after thinking): count it.
      const usage = (error as { usage?: { inputTokens: number; outputTokens: number } }).usage;
      if (usage) opts.onRead?.(pass, usage);
      throw error;
    }
    opts.onRead?.(pass, r.usage);
    return r.result;
  };

  let done = 0;
  const tickets = await mapLimit(items, concurrency, async ({ input }): Promise<ReadTicket> => {
    const out: ReadTicket = {
      id: input.id,
      checked: null,
      error: null,
      reads: {},
      secondLook: null,
    };
    const full = { ...input, knownWorkplaces, knownNames };
    const lists = { knownWorkplaces, knownNames, placeOf: opts.placeOf };
    try {
      if (opts.canSpend && !opts.canSpend()) throw new Error('not read: spending cap reached');
      // Both passes at once: faster, and in batch mode a whole round becomes one batch.
      const [a, b] = await both(read(full, 'A'), read(full, 'B'));
      out.reads = { A: a, B: b };
      out.checked = checkExtraction(a, b, opts.settings, lists);
      // Also when the total was accepted from the times (D30): a third read may see another total.
      const needsThird = unclearFields(out.checked).length > 0 || out.checked.totalFromMath;
      if (needsThird && (!opts.canSpend || opts.canSpend())) {
        try {
          const c = await read(full, 'C');
          out.reads.C = c;
          out.checked = checkExtraction(a, b, opts.settings, { ...lists, thirdRead: c });
        } catch (e) {
          // Pass C only improves suggestions; without it the ticket is still fully checked.
          if (stopsReading(e)) throw e;
        }
      }
    } catch (e) {
      if (stopsReading(e)) throw e;
      out.checked = null;
      out.error = message(e);
    }
    opts.onTicketDone?.(++done, items.length);
    return out;
  });

  // Second look at unclear names, once every ticket of the batch has been read (D28).
  const batchNames = [
    ...new Set(
      tickets.flatMap((t) => (t.checked ? [trustedName(t.checked)] : [])).filter((n) => n !== null),
    ),
  ];
  await mapLimit(tickets, concurrency, async (t, i) => {
    const { A: a, B: b } = t.reads;
    if (!t.checked || !a || !b) return;
    const candidates = batchNameCandidates(a, b, t.checked, batchNames, knownNames);
    if (candidates.length === 0 || (opts.canSpend && !opts.canSpend())) return;
    const names = [...knownNames, ...candidates];
    const input = { ...items[i]!.input, knownWorkplaces, knownNames: names };
    try {
      const [a2, b2] = await both(read(input, 'A'), read(input, 'B'));
      const retry = checkExtraction(a2, b2, opts.settings, {
        knownWorkplaces,
        knownNames: names,
        placeOf: opts.placeOf,
      });
      t.checked = withRetriedName(t.checked, retry);
      t.secondLook = { candidates, settled: retry.nameFromList };
    } catch (e) {
      if (stopsReading(e)) throw e;
      t.secondLook = { candidates, settled: false }; // the first reading stands
    }
  });

  for (const [i, t] of tickets.entries()) {
    if (t.checked)
      t.checked = { ...t.checked, flags: [...items[i]!.imageFlags, ...t.checked.flags] };
  }
  return tickets;
}

/**
 * Both reads, once both have ended: one left running could still be paid for after the job has
 * stopped. An error that stops the reading wins over one about this ticket.
 */
async function both<T>(a: Promise<T>, b: Promise<T>): Promise<[T, T]> {
  const errors = (await Promise.allSettled([a, b])).flatMap((r) =>
    r.status === 'rejected' ? [r.reason as unknown] : [],
  );
  if (errors.length > 0) throw errors.find(stopsReading) ?? errors[0];
  return [await a, await b];
}

/**
 * Runs `fn` over `items` with at most `limit` running at once; results keep their order. After a
 * failure no more are started, and it is thrown once those under way have ended.
 */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i]!, i);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  const ended = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  for (const r of ended) if (r.status === 'rejected') throw r.reason;
  return out;
}
