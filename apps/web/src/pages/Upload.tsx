// The main page, Add tickets (T5.2): files are chosen first and sent only on Send. Each file goes
// straight to storage on its own signed link, then is confirmed on its own, 3 at a time (D48).
// The server is the only record of what arrived.
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  List,
  ListItem,
  Paper,
  Radio,
  RadioGroup,
  Typography,
} from '@mui/material';
import {
  MAX_UPLOAD_BYTES,
  NOT_ARRIVED,
  type ReadSpeed,
  TOO_LARGE,
  type UploadResult,
} from '@tally/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type DragEvent, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useBlocker } from 'react-router';
import { api, ApiError } from '../api.ts';
import { UploadsProgress, WhatWaits, plural } from './Months.tsx';
import { Page } from './simple.tsx';

/** How a file is taken: read at a speed, or another ticket that a person types in (D68). */
type Speed = ReadSpeed | 'other';
/** Estimated price per ticket, in cents: batch about 10 since prompt caching (Liam, T5.2; D65). */
const CENTS_PER_TICKET = { batch: 10, now: 30 };
const SPEEDS: [Speed, string][] = [
  [
    'batch',
    `Cheaper: usually ready within an hour (at most a day); about ${CENTS_PER_TICKET.batch} US cents a ticket.`,
  ],
  ['now', `Faster: ready in minutes; about ${CENTS_PER_TICKET.now} US cents a ticket.`],
  ['other', "Other tickets, not Tally's: not read; you type each one in from its scan. Free."],
];
const SPEED_NAME: Record<Speed, string> = { batch: 'Cheaper', now: 'Faster', other: 'to type in' };
/** A scanned A4 page holds at most 4 slips (a slip is a quarter of A4, D32; D71). */
const SLIPS_A_PAGE = 4;
const AT_ONCE = 3;
/** An upload with no progress for this long has stalled: it is stopped and can be retried. */
const STALL_MS = 60_000;
const NOT_SENT = 'The file did not arrive. Check your internet connection and press Retry.';

type State =
  'ready' | 'waiting' | 'uploading' | 'confirming' | 'done' | 'duplicate' | 'rejected' | 'failed';
interface Item {
  id: number;
  file: File;
  /** Fixed when the file is sent; a file not yet sent follows the speed chosen. */
  speed?: Speed;
  state: State;
  percent: number;
  message?: string;
  pages?: number;
  /** Set once the file is in storage: a retry then only confirms it again. */
  key?: string;
  sentAgain?: boolean;
  /** The send attempt that may still change this file; Stop clears it (0). */
  run: number;
  xhr?: XMLHttpRequest;
}

const active = (i: Item) => ['waiting', 'uploading', 'confirming'].includes(i.state);
/** Stop reaches a file until the server starts checking it: that is the point of no return. */
const stoppable = (i: Item) => i.state === 'waiting' || i.state === 'uploading';
const unsent = (i: Item) => i.state === 'ready';
const files = (n: number) => plural(n, 'file');
const were = (n: number) => (n === 1 ? '1 file was' : `${n} files were`);
const size = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
/** The same file chosen twice before sending is listed once. */
const sameFile = (a: File, b: File) =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
const pagesAndTickets = (pages: number) =>
  `${plural(pages, 'page')}, up to ${plural(pages * SLIPS_A_PAGE, 'ticket')}`;

export function Upload() {
  const client = useQueryClient();
  const [speed, setSpeed] = useState<Speed>('batch');
  const [, render] = useReducer((n: number) => n + 1, 0);
  // The items are changed in place and the page drawn again: the upload loop holds them.
  const items = useRef<Item[]>([]);
  const queue = useRef<Item[]>([]);
  const running = useRef(0);
  const runs = useRef(0);
  const ids = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true; // StrictMode runs this twice
    const all = items.current;
    return () => {
      alive.current = false;
      queue.current = [];
      for (const i of all) i.xhr?.abort();
    };
  }, []);

  const sending = items.current.some(active);
  const notSent = items.current.filter(unsent);
  const failed = items.current.filter((i) => i.state === 'failed');
  // A failed file counts too: leaving would hide it, and it never arrived (nothing fails silently).
  const busy = sending || notSent.length > 0 || failed.length > 0;
  const blocker = useBlocker(busy);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // older browsers ask only with this
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  // Everything finished while the leave question was open: nothing is lost by leaving.
  useEffect(() => {
    if (blocker.state === 'blocked' && !busy) blocker.proceed();
  }, [blocker, busy]);

  function update(item: Item, change: Partial<Item>) {
    Object.assign(item, change);
    if (alive.current) render();
  }

  function put(url: string, item: Item) {
    return new Promise<void>((resolve, reject) => {
      if (!alive.current) return reject(new Error(NOT_SENT));
      const xhr = new XMLHttpRequest();
      item.xhr = xhr;
      xhr.open('PUT', url);
      let stall: ReturnType<typeof setTimeout>;
      const watch = () => {
        clearTimeout(stall);
        stall = setTimeout(() => xhr.abort(), STALL_MS);
      };
      xhr.upload.onprogress = (e) => {
        watch();
        if (e.lengthComputable) update(item, { percent: Math.floor((e.loaded * 100) / e.total) });
      };
      xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(NOT_SENT)));
      xhr.onerror = xhr.onabort = () => reject(new Error(NOT_SENT));
      xhr.onloadend = () => {
        clearTimeout(stall);
        if (item.xhr === xhr) item.xhr = undefined;
      };
      watch();
      xhr.send(item.file);
    });
  }

  async function send(item: Item): Promise<void> {
    const run = (item.run = ++runs.current);
    // Checked after every wait: the person left the page, or pressed Stop for this file.
    const stopped = () => !alive.current || item.run !== run;
    try {
      if (!item.key) {
        update(item, { state: 'uploading', percent: 0, message: undefined });
        // One link per file, asked just before it is used: a link works for 5 minutes only.
        const [link] = await api<{ key: string; url: string }[]>('/api/uploads/sign', 'POST', {
          count: 1,
        });
        if (stopped()) return;
        await put(link!.url, item);
        if (stopped()) return;
        item.key = link!.key;
      }
      // From here the server takes the file: Stop no longer reaches it.
      update(item, { state: 'confirming', message: undefined });
      const [result] = await api<UploadResult[]>('/api/uploads/complete', 'POST', {
        ...(item.speed === 'other' ? { freeForm: true } : { speed: item.speed }),
        files: [{ key: item.key, name: item.file.name }],
      });
      void client.invalidateQueries({ queryKey: ['progress'] });
      if (result!.status === 'queued') return update(item, { state: 'done', pages: result!.pages });
      // A retried confirm after the upload was lost (e.g. storage cleaned it up): send it again.
      if (result!.message === NOT_ARRIVED && !item.sentAgain && alive.current) {
        Object.assign(item, { key: undefined, sentAgain: true });
        return await send(item);
      }
      update(item, { state: result!.status, message: result!.message });
    } catch (e) {
      if (stopped()) return; // a stopped upload is back on the list, not failed
      update(item, { state: 'failed', message: (e as Error).message });
      // The session ended: the page guard sends the person to log in.
      if (e instanceof ApiError && e.status === 401) client.setQueryData(['me'], null);
    }
  }

  // Started from the Send and Retry handlers, never from an effect (StrictMode would run it twice).
  function pump() {
    while (alive.current && running.current < AT_ONCE && queue.current.length > 0) {
      const item = queue.current.shift()!;
      running.current++;
      void send(item).finally(() => {
        running.current--;
        pump();
      });
    }
  }

  /** Chosen or dropped files are only listed: nothing is sent before Send (T5.2). */
  function add(chosen: FileList | File[] | null) {
    for (const file of chosen ?? []) {
      if (items.current.some((i) => unsent(i) && sameFile(i.file, file))) continue;
      const id = ids.current++;
      // The server judges the file type by content; only the size is known here for certain.
      items.current.push(
        file.size > MAX_UPLOAD_BYTES
          ? { id, file, state: 'rejected', message: TOO_LARGE, percent: 0, run: 0 }
          : { id, file, state: 'ready', percent: 0, run: 0 },
      );
    }
    render();
  }

  function remove(item: Item) {
    items.current.splice(items.current.indexOf(item), 1); // the same array: the unmount cleanup holds it
    render();
  }

  function sendAll() {
    for (const item of items.current.filter(unsent)) {
      Object.assign(item, { speed, state: 'waiting' });
      queue.current.push(item);
    }
    render();
    pump();
  }

  function stop() {
    queue.current = [];
    for (const item of items.current.filter(stoppable)) {
      item.run = 0;
      const xhr = item.xhr;
      Object.assign(item, {
        state: 'ready',
        percent: 0,
        speed: undefined,
        xhr: undefined,
        sentAgain: false,
      });
      xhr?.abort();
    }
    render();
  }

  function retry(item: Item) {
    update(item, { state: 'waiting', message: undefined });
    queue.current.push(item);
    pump();
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    add(e.dataTransfer.files);
  }

  const done = items.current.filter((i) => i.state === 'done');
  const pages = done.reduce((n, i) => n + i.pages!, 0);
  const typedIn = done.filter((i) => i.speed === 'other');
  const refusedNow = items.current.filter((i) => i.state === 'rejected' && !i.speed);
  const shown = items.current.filter((i) => !unsent(i) && !refusedNow.includes(i));
  const canStop = items.current.some(stoppable);
  const sendLabel =
    speed === 'other'
      ? `Send ${files(notSent.length)} to type in yourself`
      : `Send ${files(notSent.length)} (${SPEED_NAME[speed]})`;
  const leaving = [
    sending &&
      'Files are still sending. If you leave now, the ones not yet sent must be added again.',
    notSent.length > 0 && `${were(notSent.length)} chosen but not sent.`,
    failed.length > 0 &&
      `${were(failed.length)} not sent: ${failed.length === 1 ? 'it' : 'they'} did not arrive.`,
  ].filter(Boolean);
  const heading = { fontWeight: 700, fontSize: '1.05rem' };

  return (
    <Page title="Add tickets">
      <WhatWaits />
      <Paper component="section" aria-label="Add tickets" sx={{ p: 3, mt: 2 }}>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Each ticket goes to the month written on it.
        </Typography>
        <Typography component="h2" sx={heading}>
          1. How should Tally handle them?
        </Typography>
        <RadioGroup value={speed} onChange={(e) => setSpeed(e.target.value as Speed)}>
          {SPEEDS.map(([value, label]) => (
            <FormControlLabel key={value} value={value} control={<Radio />} label={label} />
          ))}
        </RadioGroup>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Prices are estimates. A scanned page can hold up to {SLIPS_A_PAGE} tickets.
        </Typography>

        <Typography component="h2" sx={{ ...heading, mb: 1 }}>
          2. Choose the scans
        </Typography>
        <Box
          onDragOver={(e) => e.preventDefault()}
          onDrop={drop}
          sx={{
            border: '2px dashed',
            borderColor: 'divider',
            borderRadius: 1,
            p: 3,
            textAlign: 'center',
          }}
        >
          <Typography sx={{ mb: 2 }}>Drop PDF, JPEG or PNG files here, or</Typography>
          <Button variant="outlined" component="label">
            Choose files
            {/* Hidden from view but not from the keyboard, so Enter and Space open the picker. */}
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png"
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
              onChange={(e) => {
                add(e.target.files);
                e.target.value = ''; // so the same files can be chosen again
              }}
            />
          </Button>
        </Box>

        {notSent.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography sx={{ fontWeight: 600 }}>
              Not sent yet: {files(notSent.length)},{' '}
              {size(notSent.reduce((n, i) => n + i.file.size, 0))}
            </Typography>
            <ChosenList list={notSent} remove={remove} />
          </Box>
        )}
        {refusedNow.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography sx={{ fontWeight: 600 }}>
              Cannot be sent: {files(refusedNow.length)}
            </Typography>
            <ChosenList list={refusedNow} remove={remove} />
          </Box>
        )}

        {notSent.length > 0 && (
          <Box sx={{ mt: 3 }}>
            <Typography component="h2" sx={{ ...heading, mb: 1 }}>
              3. Send
            </Typography>
            <Button variant="contained" size="large" onClick={sendAll}>
              {sendLabel}
            </Button>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {speed === 'other'
                ? 'Nothing is sent until you press Send. These are not read and cost nothing.'
                : 'Nothing is sent until you press Send. After that, Stop works only while a file is still sending. Once a file says Sent, Tally reads it and the reading is paid.'}
            </Typography>
          </Box>
        )}
      </Paper>

      {shown.length > 0 && (
        <Paper component="section" aria-label="Sending" sx={{ p: 3, mt: 2 }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography component="h2" sx={{ ...heading, flex: 1 }}>
              {sending ? 'Sending: keep this page open until every file says Sent.' : 'Sent'}
            </Typography>
            {canStop && (
              <Button variant="outlined" onClick={stop}>
                Stop sending
              </Button>
            )}
          </Box>
          {canStop && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Stop sending puts every file still waiting or sending back under “Not sent yet”. A
              file that says Receiving or Sent can no longer be stopped: it will be read. If it was
              a mistake, remove its tickets when you check them.
            </Typography>
          )}
          {done.length > 0 && !sending && (
            <Alert
              severity="success"
              sx={{ mt: 2 }}
              action={
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {typedIn.length > 0 && (
                    // Other tickets wait outside any month until typed in (D68).
                    <Button color="inherit" component={Link} to="/review">
                      Type them in now
                    </Button>
                  )}
                  {typedIn.length < done.length && (
                    <Button color="inherit" component={Link} to="/months">
                      See your months
                    </Button>
                  )}
                </Box>
              }
            >
              {files(done.length)} sent: {pagesAndTickets(pages)}.
              {typedIn.length === done.length
                ? ' Type them in on the check screen: you can leave this page.'
                : typedIn.length > 0
                  ? ' Tally is reading the scans; the other tickets wait for you to type them in. You can leave this page.'
                  : ' Tally is reading them: you can leave this page.'}
            </Alert>
          )}
          <List>
            {shown.map((i) => (
              <ListItem key={i.id} disableGutters sx={{ display: 'block' }}>
                <Typography
                  color={i.state === 'failed' || i.state === 'rejected' ? 'error' : undefined}
                >
                  <bdi>{i.file.name}</bdi> — {describe(i)}
                  {i.state === 'failed' && (
                    <Button
                      size="small"
                      sx={{ ml: 1 }}
                      aria-label={`Retry ${i.file.name}`}
                      onClick={() => retry(i)}
                    >
                      Retry
                    </Button>
                  )}
                </Typography>
                {i.state === 'uploading' && (
                  <LinearProgress
                    variant="determinate"
                    value={i.percent}
                    aria-label={i.file.name}
                  />
                )}
              </ListItem>
            ))}
          </List>
          {(sending || failed.length > 0) && (
            <Typography variant="body2" color="text.secondary">
              If the page was closed while files were sending, add the same files again: the ones
              that already arrived are recognised and not read twice.
            </Typography>
          )}
        </Paper>
      )}

      <Box sx={{ mt: 2 }}>
        <UploadsProgress />
      </Box>

      <Dialog open={blocker.state === 'blocked'}>
        <DialogTitle>Leave this page?</DialogTitle>
        <DialogContent>
          {leaving.map((line) => (
            <Typography key={line as string} sx={{ mb: 1 }}>
              {line}
            </Typography>
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => blocker.reset?.()}>Stay</Button>
          <Button onClick={() => blocker.proceed?.()}>Leave anyway</Button>
        </DialogActions>
      </Dialog>
    </Page>
  );
}

/** Files chosen and not sent, or refused at once, each with Remove. */
function ChosenList({ list, remove }: { list: Item[]; remove: (i: Item) => void }) {
  return (
    <List dense disablePadding>
      {list.map((i) => (
        <ListItem
          key={i.id}
          disableGutters
          divider
          secondaryAction={
            // Red is for removing (D63), shown as the pointer reaches it (Liam).
            <Button
              aria-label={`Remove ${i.file.name}`}
              onClick={() => remove(i)}
              sx={{ '&:hover': { color: 'error.main', bgcolor: 'transparent' } }}
            >
              Remove
            </Button>
          }
        >
          <Typography color={i.state === 'rejected' ? 'error' : undefined} sx={{ pr: 12 }}>
            <bdi>{i.file.name}</bdi> · {size(i.file.size)}
            {i.message && `: ${i.message}`}
          </Typography>
        </ListItem>
      ))}
    </List>
  );
}

/** A sent file's state, with the speed it went at: changing the speed later never changes it. */
function describe(i: Item) {
  const speed = i.speed && i.speed !== 'other' ? ` (${SPEED_NAME[i.speed]})` : '';
  switch (i.state) {
    case 'waiting':
      return `Waiting${speed}`;
    case 'uploading':
      return `Sending ${i.percent}%${speed}`;
    case 'confirming':
      return `Receiving the file…${speed}`;
    case 'done':
      return i.speed === 'other'
        ? `Sent: ${plural(i.pages!, 'page')} to type in yourself.`
        : `Sent${speed}: ${pagesAndTickets(i.pages!)}. Tally is reading it.`;
    case 'failed':
      return `Not sent. ${i.message}`;
    case 'duplicate':
      return `Not sent again. ${i.message}`;
    default:
      return `Refused. ${i.message}`;
  }
}
