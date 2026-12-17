// T2.2: Home, the month page, the upload page and live progress, against a fake API and a fake
// upload to storage (no network).
import { MAX_UPLOAD_BYTES, NOT_ARRIVED, TOO_LARGE } from '@tally/shared';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  calls,
  choose as pick,
  click,
  container,
  dialogButton,
  open,
  replies,
  REVIEWER,
  settle,
  type,
  text,
  url,
  useFakeApi,
} from './testing.tsx';

useFakeApi();

const counts = (c: Partial<Record<string, number>> = {}) => ({
  processing: 0,
  verified: 0,
  needs_review: 0,
  needs_manual_entry: 0,
  excluded: 0,
  ...c,
});
const NOVEMBER = {
  id: 'm-nov',
  year: 2026,
  month: 11,
  status: 'open',
  tickets: counts({ verified: 628, needs_review: 10, needs_manual_entry: 2, excluded: 5 }),
};
const OCTOBER = { id: 'm-oct', year: 2026, month: 10, status: 'open', tickets: counts() };
const SEPTEMBER = { ...OCTOBER, id: 'm-sep', month: 9, status: 'closed' };

const upload = (over: object = {}) => ({
  id: 'up1',
  filename: 'scan3.pdf',
  createdAt: new Date().toISOString(),
  activeAt: new Date().toISOString(),
  pages: 40,
  splitting: false,
  failedPages: [],
  mixedPages: [],
  tickets: counts({ processing: 28, verified: 12 }),
  ...over,
});

beforeEach(() => {
  replies['GET /api/auth/me'] = { status: 200, body: REVIEWER };
  replies['GET /api/progress'] = { status: 200, body: [] };
  replies['GET /api/lists/workplace'] = { status: 200, body: [] };
  replies['GET /api/lists/name'] = { status: 200, body: [] };
});

const noDate = (review: number, manual: number) => {
  replies['GET /api/tickets?month=none&status=needs_review'] = {
    status: 200,
    body: { total: review, tickets: [] },
  };
  replies['GET /api/tickets?month=none&status=needs_manual_entry'] = {
    status: 200,
    body: { total: manual, tickets: [] },
  };
};

describe('the months page', () => {
  it('shows the current and previous month and tickets with no date', async () => {
    replies['GET /api/months'] = { status: 200, body: [SEPTEMBER, NOVEMBER, OCTOBER] };
    noDate(3, 1);
    await open('/months');
    const cards = [...container.querySelectorAll('h2')].map((h) => h.textContent);
    expect(cards).toEqual(['November 2026', 'October 2026']);
    expect(text()).toContain('Current month');
    expect(text()).toContain('12 tickets to check before the Excel is complete.');
    expect(text()).not.toContain('September');
    expect(button('Open November 2026')?.getAttribute('href')).toBe('/months/m-nov');
    expect(text()).toContain('4 tickets are in no month yet');
    expect(button('Check them')?.getAttribute('href')).toBe('/review?month=none');
    expect(text()).not.toContain('Choose files');
    expect(button('Print tickets')?.getAttribute('href')).toBe('/api/templates/v1/pdf');
  });

  it('says so when the tickets waiting for a date cannot be counted', async () => {
    replies['GET /api/months'] = { status: 200, body: [] };
    replies['GET /api/tickets?month=none&status=needs_review'] = { status: 400 };
    await open('/months');
    expect(text()).toContain('Something went wrong on our side. Try again.');
    expect(button('Try again')).toBeDefined();
  });

  it('says how to start when there is no month yet', async () => {
    replies['GET /api/months'] = { status: 200, body: [] };
    await open('/months');
    expect(text()).toContain('No months yet.');
    expect(button('Add tickets')?.getAttribute('href')).toBe('/');
  });
});

describe('the top bar and the main page (T5.2)', () => {
  it('opens on Add tickets, with Months and Spelling lists beside it', async () => {
    replies['GET /api/months'] = { status: 200, body: [] };
    await open('/');
    expect(container.querySelector('h1')?.textContent).toBe('Add tickets');
    const bar = [...container.querySelectorAll('header a')].map((a) => a.textContent);
    expect(bar).toEqual(expect.arrayContaining(['Add tickets', 'Months', 'Spelling lists']));
    expect(bar).not.toContain('Home');
    await click('Months');
    expect(url()).toBe('/months');
  });

  it('says what is waiting: tickets to check per open month, and tickets with no date', async () => {
    replies['GET /api/months'] = { status: 200, body: [SEPTEMBER, NOVEMBER, OCTOBER] };
    noDate(3, 1);
    await open('/');
    expect(text()).toContain('November 2026: 12 tickets to check');
    expect(button('Open November 2026')?.getAttribute('href')).toBe('/months/m-nov');
    expect(text()).not.toContain('October 2026'); // nothing to check there
    expect(text()).toContain('4 tickets are in no month yet');
  });

  it('sends the old upload address to the main page', async () => {
    replies['GET /api/months'] = { status: 200, body: [] };
    await open('/upload');
    expect(url()).toBe('/');
    expect(container.querySelector('h1')?.textContent).toBe('Add tickets');
  });
});

describe('the month page', () => {
  const ticket = (id: string, over: object = {}) => ({
    id,
    version: 2,
    workerName: 'Yael',
    shiftDate: '2026-11-10T00:00:00.000Z',
    totalMinutes: 510,
    status: 'verified',
    ...over,
  });

  it('lists the tickets by workplace and row, with unsorted tickets counted', async () => {
    replies['GET /api/months/m-nov'] = {
      status: 200,
      body: {
        ...NOVEMBER,
        tickets: counts({ verified: 3, needs_review: 2, excluded: 1 }),
        workplaces: [
          {
            groupId: 'g1',
            name: 'עינב',
            rows: [
              {
                name: 'Yael',
                tickets: [ticket('t1'), ticket('t2', { shiftDate: '2026-11-11T00:00:00.000Z' })],
              },
            ],
            unnamed: [
              ticket('t3', { workerName: null, totalMinutes: null, status: 'needs_review' }),
            ],
          },
          { groupId: 'g2', name: 'Empty place', rows: [], unnamed: [] },
        ],
        questions: [],
        morning: [],
        notes: { rate57Unticked: [], sameName: [] },
      },
    };
    await open('/months/m-nov');
    expect(text()).toContain('November 2026');
    expect(text()).toContain(
      '2 tickets to check. Until checked, they are left out of the downloads.',
    );
    expect(text()).toContain('3 tickets ready for the Excel; 1 removed');
    expect(text()).toContain('2 tickets are not sorted into a workplace yet');
    const place = [...container.querySelectorAll('h3')].find((h) => h.textContent === 'עינב')!;
    expect(place.getAttribute('dir')).toBe('auto');
    expect(text()).not.toContain('Empty place');
    expect(text()).toContain('10/11/26');
    expect(text()).toContain('11/11/26');
    expect(text()).toContain('8:30');
    expect(text()).toContain('Name not confirmed yet');
    expect(text()).toContain('—');
    expect(text()).toContain('To check');
  });

  describe('Download Excel', () => {
    const saved: string[] = [];
    beforeEach(() => {
      saved.length = 0;
      URL.createObjectURL = vi.fn(() => 'blob:excel');
      URL.revokeObjectURL = vi.fn();
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        saved.push(`${this.download} ${this.getAttribute('href')}`);
      });
      replies['GET /api/months/m-nov'] = { status: 200, body: SMALL };
    });
    afterEach(() => vi.restoreAllMocks());

    it("saves the month's file", async () => {
      replies['GET /api/months/m-nov/excel'] = { status: 200, body: 'xlsx bytes' };
      await open('/months/m-nov');
      await click('Download Excel');
      expect(saved).toEqual(['hours-2026-11.xlsx blob:excel']);
      expect(text()).not.toContain('went wrong');
    });

    it('says why when the file cannot be made, on the page', async () => {
      replies['GET /api/months/m-nov/excel'] = {
        status: 409,
        body: { message: 'Some tickets are still being sorted. Try again in a minute.' },
      };
      await open('/months/m-nov');
      await click('Download Excel');
      expect(saved).toEqual([]);
      expect(text()).toContain('Some tickets are still being sorted. Try again in a minute.');
      expect(button('Download Excel')?.hasAttribute('disabled')).toBe(false);
    });

    it('saves all the workplace PDFs in one ZIP', async () => {
      replies['GET /api/months/m-nov/pdfs'] = { status: 200, body: 'zip bytes' };
      await open('/months/m-nov');
      await click('Workplace PDFs');
      expect(saved).toEqual(['tickets-2026-11.zip blob:excel']);
    });

    it('saves one workplace’s PDF under its Hebrew name, only where tickets are ready', async () => {
      const name = 'עינב נובמבר 2026.pdf';
      replies['GET /api/months/m-nov/pdfs?workplace=g1'] = {
        status: 200,
        body: 'pdf bytes',
        headers: {
          'content-disposition': `attachment; filename="workplace.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
        },
      };
      await open('/months/m-nov');
      // Golan Farm has no ready ticket, so one button: עינב's.
      expect(
        [...container.querySelectorAll('button')].filter((b) => b.textContent === 'Download PDF'),
      ).toHaveLength(1);
      await click('Download PDF');
      expect(saved).toEqual([`${name} blob:excel`]);
      expect(button('Download PDF')?.getAttribute('aria-label')).toBe('Download PDF for עינב');
    });

    it('falls back to its own name when the server’s is broken', async () => {
      replies['GET /api/months/m-nov/pdfs?workplace=g1'] = {
        status: 200,
        body: 'pdf bytes',
        headers: { 'content-disposition': "attachment; filename*=UTF-8''%E0%A4%A" },
      };
      await open('/months/m-nov');
      await click('Download PDF');
      expect(saved).toEqual(['עינב.pdf blob:excel']);
    });

    it('says why one workplace’s PDF cannot be made, under that workplace', async () => {
      const why = 'This workplace has no ready tickets in this month.';
      replies['GET /api/months/m-nov/pdfs?workplace=g1'] = { status: 404, body: { message: why } };
      await open('/months/m-nov');
      await click('Download PDF');
      const place = [...container.querySelectorAll('h3')].find((h) => h.textContent === 'עינב')!;
      expect(place.parentElement!.textContent).toContain(why);
      expect(text().split(why)).toHaveLength(2); // shown once, not at the top as well
    });

    it('says why when the PDFs cannot be made, on the page', async () => {
      replies['GET /api/months/m-nov/pdfs'] = {
        status: 409,
        body: { message: 'Some tickets are still being sorted. Try again in a minute.' },
      };
      await open('/months/m-nov');
      await click('Workplace PDFs');
      expect(saved).toEqual([]);
      expect(text()).toContain('Some tickets are still being sorted. Try again in a minute.');
    });

    it('offers no downloads once the month is closing', async () => {
      replies['GET /api/months/m-nov'] = { status: 200, body: { ...SMALL, status: 'closing' } };
      await open('/months/m-nov');
      for (const label of ['Download Excel', 'Workplace PDFs', 'Download PDF']) {
        expect(button(label)).toBeUndefined();
      }
    });
  });

  const SMALL = {
    ...NOVEMBER,
    tickets: counts({ verified: 1, needs_review: 1 }),
    workplaces: [
      {
        groupId: 'g1',
        name: 'עינב',
        rows: [{ name: 'Yael', tickets: [ticket('t1')] }],
        unnamed: [],
      },
      {
        groupId: 'g2',
        name: 'Golan Farm',
        rows: [{ name: 'Kwame', tickets: [ticket('t2', { status: 'needs_review' })] }],
        unnamed: [],
      },
    ],
    questions: [],
    morning: [],
    notes: { rate57Unticked: [], sameName: [] },
  };

  it('lists the morning hours, adds one for a place, and removes one (D66)', async () => {
    replies['GET /api/months/m-nov'] = {
      status: 200,
      body: { ...SMALL, morning: [{ id: 'e1', groupId: 'g1', place: 'עינב', minutes: 2250 }] },
    };
    replies['GET /api/lists/workplace'] = {
      status: 200,
      body: [{ name: 'מאפייה', spellings: [] }],
    };
    replies['POST /api/months/m-nov/morning'] = { status: 204 };
    replies['DELETE /api/months/m-nov/morning/e1'] = { status: 204 };
    await open('/months/m-nov');
    expect(text()).toContain('Add morning hours');
    expect(text()).toContain('עינב: 37.5 hours (37 h 30 min)');
    // The list's places and the month's, to choose from.
    await act(async () => {
      container
        .querySelector<HTMLElement>('[role="combobox"]')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    const options = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['מאפייה', 'עינב', 'Golan Farm']));
    await act(async () =>
      (
        [...document.querySelectorAll('[role="option"]')].find(
          (o) => o.textContent === 'מאפייה',
        ) as HTMLElement
      ).click(),
    );
    await settle();
    await type('Hours, e.g. 37.5', '4.25');
    await click('Add');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
      place: 'מאפייה',
      hours: '4.25',
    });
    await click('Remove');
    // It asks first: nothing is removed until confirmed.
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(document.body.textContent).toContain('Remove these morning hours?');
    await act(async () => dialogButton('Remove')!.click());
    await settle();
    expect(calls.some((c) => c.method === 'DELETE' && c.path.endsWith('/morning/e1'))).toBe(true);
  });

  it('notes a ticket on the 57 list that is not ticked, and a name written two ways (D66)', async () => {
    replies['GET /api/months/m-nov'] = {
      status: 200,
      body: {
        ...SMALL,
        notes: {
          rate57Unticked: [{ ticketId: 't1', name: 'Yael', place: 'עינב' }],
          sameName: [{ name: 'Kwame', place: 'Golan Farm' }],
        },
      },
    };
    await open('/months/m-nov');
    expect(text()).toContain('Yael at עינב is on the 57 list, but this ticket is not ticked 57.');
    expect(button('Open the ticket')?.getAttribute('href')).toBe('/months/m-nov/check/t1');
    expect(text()).toContain('the name Kwame is written in different ways');
  });

  it('searches the tickets by name, workplace or date, and opens one for review', async () => {
    replies['GET /api/months/m-nov'] = { status: 200, body: SMALL };
    await open('/months/m-nov');
    expect(button('Check next')?.getAttribute('href')).toBe('/months/m-nov/check');
    const search = async (value: string) => {
      const input = [...container.querySelectorAll('input')].find((i) =>
        i.labels?.[0]?.textContent?.startsWith('Search'),
      )!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await search('kwa');
    expect(text()).toContain('Kwame');
    expect(text()).not.toContain('Yael');
    await search('עינב');
    expect(text()).toContain('Yael');
    expect(text()).not.toContain('Kwame');
    await search('nobody');
    expect(text()).toContain('No ticket matches.');
    await search('');
    expect(container.querySelector('[aria-label="Remove Yael, 10/11/26"]')).not.toBeNull();
    await click('Open');
    expect(url()).toBe('/months/m-nov/check/t1');
  });

  it('offers no Remove on a typed-in shift: in its form, not all its shifts at once (D68)', async () => {
    replies['GET /api/months/m-nov'] = {
      status: 200,
      body: {
        ...SMALL,
        workplaces: [
          {
            groupId: 'g1',
            name: 'עינב',
            rows: [{ name: 'Yael', tickets: [ticket('t1', { freeForm: true })] }],
            unnamed: [],
          },
        ],
      },
    };
    await open('/months/m-nov');
    expect(container.querySelector('[aria-label="Open Yael, 10/11/26"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Remove Yael, 10/11/26"]')).toBeNull();
  });

  it('removes a ticket after asking, naming the version shown', async () => {
    replies['GET /api/months/m-nov'] = { status: 200, body: SMALL };
    replies['POST /api/tickets/t1/exclude'] = {
      status: 409,
      body: { message: 'Someone else changed this ticket. Reload it.' },
    };
    await open('/months/m-nov');
    await click('Remove');
    expect(document.body.textContent).toContain('Remove this ticket?');
    await act(async () => dialogButton('Remove')!.click());
    await settle();
    expect(calls.find((c) => c.path === '/api/tickets/t1/exclude')!.body).toEqual({ version: 2 });
    expect(text()).toContain('Someone else changed this ticket. Reload it.');
    expect(calls.filter((c) => c.path === '/api/months/m-nov').length).toBe(2);
  });

  it('shows the server message for a month that does not exist', async () => {
    replies['GET /api/months/nope'] = { status: 404, body: { message: 'There is no such month.' } };
    await open('/months/nope');
    expect(text()).toContain('There is no such month.');
  });
});

describe('live progress', () => {
  it('asks every 3 seconds while an upload is being read, and stops when it is done', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    replies['GET /api/months'] = { status: 200, body: [] };
    replies['GET /api/progress'] = { status: 200, body: [upload({ filename: 'סריקה.pdf' })] };
    await open('/');
    expect(text()).toContain('סריקה.pdf: reading: 12 of 40 tickets done');
    const opened = calls.filter((c) => c.path === '/api/progress').length;
    const asked = () => calls.filter((c) => c.path === '/api/progress').length - opened;
    await act(async () => vi.advanceTimersByTime(3000));
    await settle();
    expect(asked()).toBe(1);

    replies['GET /api/progress'] = {
      status: 200,
      body: [upload({ tickets: counts({ verified: 38, needs_review: 2 }), failedPages: [4, 9] })],
    };
    await act(async () => vi.advanceTimersByTime(3000));
    await settle();
    // Pages not opened: the upload is not counted as fully read (D77).
    expect(text()).not.toContain('fully read');
    expect(text()).toContain('2 pages could not be opened: scan them again');
    await act(async () => vi.advanceTimersByTime(9000));
    await settle();
    expect(asked()).toBe(2);
  });

  it('names the pages refused for holding a Tally ticket and another ticket (D77)', async () => {
    replies['GET /api/months'] = { status: 200, body: [] };
    replies['GET /api/progress'] = {
      status: 200,
      body: [
        upload({ tickets: counts({ verified: 3 }), mixedPages: [2] }),
        upload({ id: 'b', filename: 'b.pdf', tickets: counts(), mixedPages: [0, 3, 6] }),
      ],
    };
    await open('/');
    expect(text()).toContain('scan3.pdf: read.Page 3 was not read: Tally found a Tally ticket');
    expect(text()).toContain('such as another ticket or a damaged Tally ticket');
    expect(text()).toContain('Pages 1, 4 and 7 were not read');
    expect(text()).toContain('b.pdf: nothing read.');
    // An upload with pages not read is not counted as fully read.
    expect(text()).not.toContain('fully read');
    replies['POST /api/progress/b/rescanned'] = { status: 204, body: '' };
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="I added the new scan of b.pdf"]')!
        .click(),
    );
    await settle();
    expect(calls.some((c) => c.path === '/api/progress/b/rescanned')).toBe(true);
  });

  it('says when an upload is splitting, and when reading it stopped', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    replies['GET /api/months'] = { status: 200, body: [] };
    const old = new Date(Date.now() - 27 * 3600_000).toISOString();
    replies['GET /api/progress'] = {
      status: 200,
      body: [
        upload({ id: 'a', splitting: true, pages: 3 }),
        upload({ id: 'b', createdAt: old, activeAt: old }),
        // An old upload with a ticket sent to be read again is not stuck.
        upload({ id: 'c', filename: 'old.pdf', createdAt: old }),
      ],
    };
    await open('/');
    const opened = calls.filter((c) => c.path === '/api/progress').length;
    expect(text()).toContain('scan3.pdf: getting the pages ready to read…');
    expect(text()).toContain('Reading this upload stopped. Tell your admin.');
    expect(text()).toContain('old.pdf: reading: 12 of 40 tickets done');

    replies['GET /api/progress'] = {
      status: 200,
      body: [upload({ id: 'b', createdAt: old, activeAt: old })],
    };
    await act(async () => vi.advanceTimersByTime(3000));
    await settle();
    await act(async () => vi.advanceTimersByTime(9000));
    await settle();
    expect(calls.filter((c) => c.path === '/api/progress').length).toBe(opened + 1);
  });
});

describe('live counts', () => {
  it('asks for the months every 3 seconds while reading, and for 2 minutes after', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    replies['GET /api/months'] = { status: 200, body: [NOVEMBER] };
    replies['GET /api/progress'] = { status: 200, body: [upload()] };
    await open('/');
    const asked = () => calls.filter((c) => c.path === '/api/months').length;
    const wait = async (ms: number) => {
      await act(async () => vi.advanceTimersByTime(ms));
      await settle();
    };
    expect(asked()).toBe(1);
    await wait(3000);
    expect(asked()).toBe(2);

    replies['GET /api/progress'] = {
      status: 200,
      body: [upload({ tickets: counts({ verified: 40 }) })],
    };
    await wait(3000);
    const idle = asked();
    await wait(60_000);
    expect(asked()).toBeGreaterThan(idle);
    await wait(63_000);
    const after = asked();
    await wait(9000);
    expect(asked()).toBe(after);
  });
});

/** Stands in for the browser's upload to storage; each test answers it by hand. */
class FakeXhr {
  static all: FakeXhr[] = [];
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onloadend: (() => void) | null = null;
  status = 0;
  url = '';
  body: unknown;
  aborted = false;
  open(method: string, url: string) {
    expect(method).toBe('PUT');
    this.url = url;
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.all.push(this);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
    this.onloadend?.();
  }
  async respond(status: number) {
    this.status = status;
    await act(async () => {
      this.onload?.();
      this.onloadend?.();
    });
    await settle();
  }
  async fail() {
    await act(async () => {
      this.onerror?.();
      this.onloadend?.();
    });
    await settle();
  }
}

describe('the upload page', () => {
  let signed: number;
  beforeEach(() => {
    FakeXhr.all = [];
    signed = 0;
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    replies['GET /api/months'] = { status: 200, body: [] };
    replies['POST /api/uploads/sign'] = () => {
      signed++;
      return { status: 200, body: [{ key: `uploads/k${signed}`, url: `https://s3/k${signed}` }] };
    };
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return {
        status: 200,
        body: [{ key: files[0]!.key, status: 'queued', uploadId: 'u', pages: 4 }],
      };
    };
  });

  const pdf = (name: string) => new File(['%PDF-'], name, { type: 'application/pdf' });

  /** Chooses files: they are only listed, nothing is sent (T5.2). */
  async function choose(...files: File[]) {
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await settle();
  }

  const sendButton = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Send ')) as
      HTMLButtonElement | undefined;
  async function send() {
    await act(async () => sendButton()!.click());
    await settle();
  }
  async function chooseAndSend(...files: File[]) {
    await choose(...files);
    await send();
  }
  const signs = () => calls.filter((c) => c.path === '/api/uploads/sign');
  const confirms = () => calls.filter((c) => c.path === '/api/uploads/complete');
  const speed = (label: string) =>
    [...container.querySelectorAll('input[type=radio]')].find((r) =>
      (r as HTMLInputElement).labels?.[0]?.textContent?.startsWith(label),
    ) as HTMLInputElement;
  const removes = () =>
    [...container.querySelectorAll('button')].filter((b) => b.textContent === 'Remove');

  it('sends nothing when files are chosen, and lists them with their size', async () => {
    await open('/');
    await choose(pdf('a.pdf'), pdf('b.pdf'));
    expect(signs()).toHaveLength(0);
    expect(FakeXhr.all).toHaveLength(0);
    expect(text()).toContain('Not sent yet: 2 files');
    expect(text()).toContain('a.pdf');
    expect(removes()).toHaveLength(2);
    expect(sendButton()?.textContent).toBe('Send 2 files (Cheaper)');
  });

  it('takes a chosen file off the list with Remove', async () => {
    await open('/');
    await choose(pdf('a.pdf'), pdf('b.pdf'));
    await act(async () => removes()[0]!.click());
    await settle();
    expect(text()).not.toContain('a.pdf');
    expect(sendButton()?.textContent).toBe('Send 1 file (Cheaper)');
    await act(async () => removes()[0]!.click());
    await settle();
    expect(sendButton()).toBeUndefined();
    expect(text()).not.toContain('Not sent yet:');
  });

  it('uses the speed chosen when Send is pressed, and names it on the button', async () => {
    await open('/');
    expect(text()).toContain('about 10 US cents a ticket');
    expect(text()).toContain('Faster: ready in minutes; about 30 US cents a ticket.');
    await choose(pdf('a.pdf'));
    await act(async () => speed('Faster').click());
    await settle();
    expect(sendButton()?.textContent).toBe('Send 1 file (Faster)');
    await send();
    await FakeXhr.all[0]!.respond(200);
    expect(confirms()[0]!.body).toEqual({
      speed: 'now',
      files: [{ key: 'uploads/k1', name: 'a.pdf' }],
    });
  });

  it('uploads each file on its own, 3 at a time, and shows how far each has come', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'), pdf('d.pdf'));
    expect(FakeXhr.all).toHaveLength(3);
    expect(FakeXhr.all[0]!.url).toBe('https://s3/k1');
    expect(signs().map((c) => c.body)).toEqual([{ count: 1 }, { count: 1 }, { count: 1 }]);
    expect(text()).not.toContain('Not sent yet:');

    await act(async () =>
      FakeXhr.all[0]!.upload.onprogress!({
        lengthComputable: true,
        loaded: 1,
        total: 4,
      } as ProgressEvent),
    );
    expect(text()).toContain('Sending 25% (Cheaper)');

    await FakeXhr.all[0]!.respond(200);
    expect(confirms()[0]!.body).toEqual({
      speed: 'batch',
      files: [{ key: 'uploads/k1', name: 'a.pdf' }],
    });
    // A page holds up to 4 slips (D32, D71): the tickets are known only once the pages are split.
    expect(text()).toContain('Sent (Cheaper): 4 pages, up to 16 tickets. Tally is reading it.');
    expect(FakeXhr.all).toHaveLength(4); // the fourth file starts when one finishes

    for (const x of FakeXhr.all.slice(1)) await x.respond(200);
    expect(confirms()).toHaveLength(4);
    expect(text()).toContain('4 files sent: 16 pages, up to 64 tickets.');
    expect(text()).not.toContain('$');
  });

  it('keeps files chosen while others are sending until Send is pressed again', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await act(async () => speed('Faster').click()); // the speed stays free for the next files
    await settle();
    await choose(pdf('b.pdf'));
    expect(signs()).toHaveLength(1);
    expect(text()).toContain('Sending 0% (Cheaper)'); // the running file keeps its speed
    await send();
    expect(signs()).toHaveLength(2);
    await FakeXhr.all[1]!.respond(200);
    expect(confirms()[0]!.body).toMatchObject({ speed: 'now' });
  });

  it('stops sending: files not yet sent go back to the list, nothing of them is confirmed', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'), pdf('d.pdf'));
    await FakeXhr.all[0]!.respond(200); // a.pdf is sent; d.pdf starts
    expect(confirms()).toHaveLength(1);
    await click('Stop sending');
    expect(FakeXhr.all.slice(1).every((x) => x.aborted)).toBe(true);
    expect(confirms()).toHaveLength(1);
    expect(text()).toContain('Not sent yet: 3 files');
    expect(text()).not.toContain('did not arrive');
    expect(text()).toContain('Sent (Cheaper): 4 pages');
    expect(button('Stop sending')).toBeUndefined();

    await send(); // they can be sent again, each on a new link
    expect(signs()).toHaveLength(7);
    for (const x of FakeXhr.all.slice(4)) await x.respond(200);
    expect(confirms()).toHaveLength(4);
  });

  it('stops a file while its upload link is still being asked for', async () => {
    let answer!: () => void;
    replies['POST /api/uploads/sign'] = () =>
      new Promise((resolve) => {
        answer = () =>
          resolve({ status: 200, body: [{ key: 'uploads/k1', url: 'https://s3/k1' }] });
      });
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await click('Stop sending');
    await act(async () => answer());
    await settle();
    expect(FakeXhr.all).toHaveLength(0);
    expect(confirms()).toHaveLength(0);
    expect(text()).toContain('Not sent yet: 1 file');
  });

  it('cannot stop a file the server is already checking', async () => {
    let answer!: () => void;
    replies['POST /api/uploads/complete'] = () =>
      new Promise((resolve) => {
        answer = () =>
          resolve({
            status: 200,
            body: [{ key: 'uploads/k1', status: 'queued', uploadId: 'u', pages: 2 }],
          });
      });
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await FakeXhr.all[0]!.respond(200);
    expect(text()).toContain('Receiving the file');
    expect(button('Stop sending')).toBeUndefined();
    await act(async () => answer());
    await settle();
    expect(text()).toContain('Sent (Cheaper): 2 pages, up to 8 tickets.');
  });

  it('never confirms a stopped file; sent again, the server’s duplicate answer is shown', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await click('Stop sending');
    expect(FakeXhr.all[0]!.aborted).toBe(true);
    expect(confirms()).toHaveLength(0);
    // Had the stopped file arrived anyway, the server knows it by its content (uploads.service).
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return {
        status: 200,
        body: [
          { key: files[0]!.key, status: 'duplicate', message: 'This file was already uploaded.' },
        ],
      };
    };
    await send();
    await FakeXhr.all[1]!.respond(200);
    expect(confirms().map((c) => c.body)).toEqual([
      { speed: 'batch', files: [{ key: 'uploads/k2', name: 'a.pdf' }] },
    ]);
    expect(text()).toContain('Not sent again. This file was already uploaded.');
  });

  it('stops a file waiting to be retried: sent again, it is only confirmed, at the new speed', async () => {
    await open('/');
    replies['POST /api/uploads/complete'] = { status: 500 };
    await chooseAndSend(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'), pdf('d.pdf'));
    await FakeXhr.all[0]!.respond(200); // a.pdf arrived but its confirm failed; d.pdf starts
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return {
        status: 200,
        body: [{ key: files[0]!.key, status: 'queued', uploadId: 'u', pages: 1 }],
      };
    };
    await click('Retry'); // three are sending: a.pdf waits its turn
    expect(text()).toContain('a.pdf — Waiting (Cheaper)');
    await click('Stop sending');
    expect(confirms()).toHaveLength(1);
    await act(async () => speed('Faster').click());
    await send();
    const xhrs = FakeXhr.all.length;
    const a = confirms().find((c) => c !== confirms()[0] && JSON.stringify(c.body).includes('k1'));
    expect(a?.body).toEqual({ speed: 'now', files: [{ key: 'uploads/k1', name: 'a.pdf' }] });
    expect(FakeXhr.all.length).toBe(xhrs); // no new upload for a.pdf
  });

  it('lists a file chosen twice before sending only once', async () => {
    await open('/');
    const a = pdf('a.pdf');
    await choose(a);
    await choose(a, pdf('b.pdf'));
    expect(text()).toContain('Not sent yet: 2 files');
  });

  it('has no choice for other tickets: Tally finds them itself (D76)', async () => {
    await open('/');
    expect(document.querySelectorAll('input[type="radio"]')).toHaveLength(2);
    // The scanning rule is on the page (D77).
    expect(text()).toContain('Any other ticket goes on a page of its own');
    expect(text()).toContain('Never put a Tally ticket and another ticket on the same page');
    await chooseAndSend(pdf('a.pdf'));
    await FakeXhr.all[0]!.respond(200);
    expect(confirms()[0]!.body).not.toHaveProperty('freeForm');
    expect(button('See your months')?.getAttribute('href')).toBe('/months');
  });

  it('lets a failed file be tried again, from the step that failed', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'), pdf('b.pdf'));
    await FakeXhr.all[0]!.fail();
    expect(text()).toContain(
      'Not sent. The file did not arrive. Check your internet connection and press Retry.',
    );

    replies['POST /api/uploads/complete'] = { status: 500 };
    await FakeXhr.all[1]!.respond(200);
    expect(confirms()[0]!.body).toEqual({
      speed: 'batch',
      files: [{ key: 'uploads/k2', name: 'b.pdf' }],
    });
    expect(text()).toContain('Something went wrong on our side. Try again.');

    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return {
        status: 200,
        body: [{ key: files[0]!.key, status: 'queued', uploadId: 'u', pages: 1 }],
      };
    };
    const retries = () =>
      [...container.querySelectorAll('button')].filter((b) => b.textContent === 'Retry');
    expect(retries()).toHaveLength(2);
    await act(async () => retries()[1]!.click()); // the confirm failed: same key again, no new upload
    await settle();
    expect(confirms().at(-1)!.body).toEqual({
      speed: 'batch',
      files: [{ key: 'uploads/k2', name: 'b.pdf' }],
    });
    expect(FakeXhr.all).toHaveLength(2);

    await act(async () => retries()[0]!.click()); // the upload failed: a new link
    await settle();
    expect(FakeXhr.all).toHaveLength(3);
    expect(FakeXhr.all[2]!.url).toBe('https://s3/k3');
  });

  it('uploads the file again when a retried confirm finds it never arrived', async () => {
    await open('/');
    replies['POST /api/uploads/complete'] = { status: 500 };
    await chooseAndSend(pdf('a.pdf'));
    await FakeXhr.all[0]!.respond(200);
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return files[0]!.key === 'uploads/k1'
        ? { status: 200, body: [{ key: 'uploads/k1', status: 'rejected', message: NOT_ARRIVED }] }
        : {
            status: 200,
            body: [{ key: files[0]!.key, status: 'queued', uploadId: 'u', pages: 1 }],
          };
    };
    await click('Retry');
    expect(FakeXhr.all).toHaveLength(2);
    await FakeXhr.all[1]!.respond(200);
    expect(text()).toContain('Sent (Cheaper): 1 page, up to 4 tickets.');
  });

  it('shows duplicates and refused files with the server message and no Retry', async () => {
    await open('/');
    const big = pdf('huge.pdf');
    Object.defineProperty(big, 'size', { value: MAX_UPLOAD_BYTES + 1 });
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      const key = files[0]!.key;
      return key === 'uploads/k1'
        ? {
            status: 200,
            body: [{ key, status: 'duplicate', message: 'This file was already uploaded.' }],
          }
        : {
            status: 200,
            body: [
              { key, status: 'rejected', message: 'Only PDF, JPEG and PNG files can be read.' },
            ],
          };
    };
    await choose(big, pdf('again.pdf'), new File(['x'], 'notes.txt'));
    expect(text()).toContain(TOO_LARGE); // refused at once, before Send
    expect(sendButton()?.textContent).toBe('Send 2 files (Cheaper)');
    await send();
    expect(FakeXhr.all).toHaveLength(2); // the big file is never sent
    await FakeXhr.all[0]!.respond(200);
    await FakeXhr.all[1]!.respond(200);
    expect(text()).toContain('This file was already uploaded.');
    expect(text()).toContain('Only PDF, JPEG and PNG files can be read.');
    expect(button('Retry')).toBeUndefined();
  });

  it('logs out when the session ended during an upload', async () => {
    await open('/');
    replies['POST /api/uploads/sign'] = { status: 401, body: { message: 'Please log in.' } };
    await chooseAndSend(pdf('a.pdf'));
    expect(url()).toBe('/login?next=%2F&expired=1');
  });

  const anywhere = (label: string) =>
    [...document.body.querySelectorAll('button, a')].find((b) => b.textContent === label) as
      HTMLElement | undefined;

  it('fails a file that storage refuses, and offers Retry', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await FakeXhr.all[0]!.respond(403);
    expect(text()).toContain('Not sent. The file did not arrive.');
    expect(button('Retry')).toBeDefined();
    expect(confirms()).toHaveLength(0);
  });

  it('stops an upload with no progress for a minute, and offers Retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await act(async () => vi.advanceTimersByTime(60_000));
    await settle();
    expect(FakeXhr.all[0]!.aborted).toBe(true);
    expect(button('Retry')).toBeDefined();
  });

  it('refuses a file that never arrives even when sent again', async () => {
    await open('/');
    replies['POST /api/uploads/complete'] = { status: 500 };
    await chooseAndSend(pdf('a.pdf'));
    await FakeXhr.all[0]!.respond(200);
    replies['POST /api/uploads/complete'] = (body) => {
      const { files } = body as { files: { key: string }[] };
      return {
        status: 200,
        body: [{ key: files[0]!.key, status: 'rejected', message: NOT_ARRIVED }],
      };
    };
    await click('Retry');
    await FakeXhr.all[1]!.respond(200);
    expect(FakeXhr.all).toHaveLength(2);
    expect(text()).toContain(NOT_ARRIVED);
    expect(button('Retry')).toBeUndefined();
  });

  it('asks before leaving while files upload, and stops them on leaving', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await pick(REVIEWER.email, 'Log out');
    expect(document.body.textContent).toContain('Files are still sending.');
    await act(async () => anywhere('Stay')!.click());
    await settle();
    expect(url()).toBe('/');
    expect(calls.some((c) => c.path === '/api/auth/logout')).toBe(false);

    await click('Months');
    await act(async () => anywhere('Leave anyway')!.click());
    await settle();
    expect(url()).toBe('/months');
    expect(FakeXhr.all[0]!.aborted).toBe(true);
    expect(confirms()).toHaveLength(0);
  });

  it('asks before leaving with files chosen but not sent', async () => {
    await open('/');
    await choose(pdf('a.pdf'), pdf('b.pdf'));
    await click('Months');
    expect(document.body.textContent).toContain('2 files were chosen but not sent.');
    await act(async () => anywhere('Stay')!.click());
    await settle();
    expect(url()).toBe('/');
    await click('Months');
    await act(async () => anywhere('Leave anyway')!.click());
    await settle();
    expect(url()).toBe('/months');
    expect(signs()).toHaveLength(0);
  });

  it('leaves by itself when the files finish while it asks', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await click('Months');
    expect(document.body.textContent).toContain('Files are still sending.');
    await FakeXhr.all[0]!.respond(200);
    expect(url()).toBe('/months');
  });

  it('does not leave by itself when a file fails while it asks, and warns about it', async () => {
    await open('/');
    await chooseAndSend(pdf('a.pdf'));
    await click('Months');
    await FakeXhr.all[0]!.fail();
    expect(url()).toBe('/');
    expect(document.body.textContent).toContain('1 file was not sent: it did not arrive.');
    await act(async () => anywhere('Stay')!.click());
    await settle();
    expect(button('Retry')).toBeDefined();
  });
});

describe('closing a month', () => {
  const MONTH = {
    ...NOVEMBER,
    workplaces: [],
    questions: [],
    morning: [],
    notes: { rate57Unticked: [], sameName: [] },
  };
  const typeInDialog = async (value: string) => {
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="text"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  const saved: string[] = [];
  beforeEach(() => {
    saved.length = 0;
    URL.createObjectURL = vi.fn(() => 'blob:file');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    replies['GET /api/months/m-nov'] = { status: 200, body: MONTH };
    replies['GET /api/months/m-nov/excel'] = { status: 200, body: 'xlsx' };
    replies['GET /api/months/m-nov/pdfs'] = { status: 200, body: 'zip' };
  });
  afterEach(() => vi.restoreAllMocks());
  const posted = () => calls.filter((c) => c.path === '/api/months/m-nov/close');
  const closeNow = async () => {
    await act(async () => dialogButton('Close month')!.click());
    await settle();
  };

  it('asks for the month’s name, and shows why it cannot close', async () => {
    replies['POST /api/months/m-nov/close'] = {
      status: 409,
      body: { message: 'Some tickets are still being read. Try again when reading has finished.' },
    };
    await open('/months/m-nov');
    await click('Close month');
    expect(document.body.textContent).toContain('Close November 2026?');
    expect(document.body.textContent).toContain('12 tickets still to check');
    expect(dialogButton('Close month')!.hasAttribute('disabled')).toBe(true);
    await typeInDialog('November 2025');
    expect(dialogButton('Close month')!.hasAttribute('disabled')).toBe(true);
    await typeInDialog(' november  2026 ');
    expect(dialogButton('Close month')!.hasAttribute('disabled')).toBe(false);
    await closeNow();
    expect(posted()[0]!.body).toEqual({ name: ' november  2026 ' });
    expect(document.body.textContent).toContain(
      'Some tickets are still being read. Try again when reading has finished.',
    );
  });

  it('warns before closing while scanned pages were not read (D77)', async () => {
    replies['GET /api/progress'] = {
      status: 200,
      body: [upload({ tickets: counts({ verified: 3 }), mixedPages: [2], failedPages: [5] })],
    };
    await open('/months/m-nov');
    await click('Close month');
    expect(document.body.textContent).toContain('2 scanned pages could not be read');
  });

  it('downloads the final Excel and PDFs first, ticked by default (Q15)', async () => {
    replies['POST /api/months/m-nov/close'] = { status: 202, body: '' };
    await open('/months/m-nov');
    await click('Close month');
    expect(
      document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.checked,
    ).toBe(true);
    await typeInDialog('November 2026');
    await closeNow();
    expect(saved).toEqual(['hours-2026-11.xlsx', 'tickets-2026-11.zip']);
    expect(posted()).toHaveLength(1);
  });

  it('does not close when a file could not be downloaded', async () => {
    replies['GET /api/months/m-nov/pdfs'] = {
      status: 409,
      body: { message: 'Some tickets are still being sorted. Try again in a minute.' },
    };
    await open('/months/m-nov');
    await click('Close month');
    await typeInDialog('November 2026');
    await closeNow();
    expect(saved).toEqual(['hours-2026-11.xlsx']);
    expect(posted()).toHaveLength(0);
    expect(document.body.textContent).toContain(
      'Some tickets are still being sorted. Try again in a minute.',
    );
  });

  it('closes straight away when unticked, and starts afresh when opened again', async () => {
    replies['POST /api/months/m-nov/close'] = {
      status: 409,
      body: { message: 'Download the Excel and the workplace PDFs before closing the month.' },
    };
    await open('/months/m-nov');
    await click('Close month');
    await typeInDialog('November 2026');
    await act(async () =>
      document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.click(),
    );
    await closeNow();
    expect(saved).toEqual([]);
    expect(posted()).toHaveLength(1);
    await act(async () => dialogButton('Cancel')!.click());
    await settle();
    await click('Close month');
    expect(
      document.querySelector<HTMLInputElement>('[role="dialog"] input[type="text"]')!.value,
    ).toBe('');
    expect(
      document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.checked,
    ).toBe(true);
    expect(document.body.textContent).not.toContain(
      'Download the Excel and the workplace PDFs before',
    );
  });

  it('shows a month being closed, then only its summary', async () => {
    replies['GET /api/months/m-nov'] = { status: 200, body: MONTH };
    replies['POST /api/months/m-nov/close'] = { status: 202, body: '' };
    await open('/months/m-nov');
    await click('Close month');
    await typeInDialog('November 2026');
    replies['GET /api/months/m-nov'] = { status: 200, body: { ...MONTH, status: 'closing' } };
    await closeNow();
    expect(text()).toContain('This month is being closed');
    expect(button('Download Excel')).toBeUndefined();
    expect(text()).not.toContain('Lists that help reading');

    replies['GET /api/months/m-nov'] = {
      status: 200,
      body: {
        ...MONTH,
        status: 'closed',
        tickets: counts(),
        closedAt: '2026-12-20T23:30:00.000Z',
        summaryTicketCount: 640,
        summaryTotalMinutes: 307_200,
      },
    };
    await open('/months/m-nov');
    expect(text()).toContain('Closed on 21/12/26'); // 23:30 UTC is the next day in Israel
    expect(text()).toContain('640 ready tickets, 5120:00 hours');
    expect(button('Close month')).toBeUndefined();
  });

  describe('the warning before a month is deleted by itself', () => {
    afterEach(() => vi.useRealTimers());
    const at = async (iso: string, path: string) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
      replies['GET /api/months'] = { status: 200, body: [NOVEMBER] };
      replies['GET /api/months/m-nov'] = { status: 200, body: MONTH };
      replies['GET /api/tickets?month=none&status=needs_review'] = {
        status: 200,
        body: { total: 0, tickets: [] },
      };
      replies['GET /api/tickets?month=none&status=needs_manual_entry'] = {
        status: 200,
        body: { total: 0, tickets: [] },
      };
      await open(path);
    };
    const WARNING = 'November 2026 will be deleted automatically on 29/01/27';

    it('shows from day 50 after the month, on the months page and on the month page', async () => {
      await at('2027-01-19T08:00:00Z', '/months');
      expect(text()).toContain(WARNING);
      await at('2027-01-19T08:00:00Z', '/months/m-nov');
      expect(text()).toContain(WARNING);
    });

    it('does not show the day before', async () => {
      await at('2027-01-18T08:00:00Z', '/months');
      expect(text()).not.toContain('deleted automatically');
    });
  });
});
