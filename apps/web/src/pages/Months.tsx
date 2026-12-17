// The months page, the month page, and the uploads still being read (section 9).
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  List,
  ListItem,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import {
  AGENCY_TIME_ZONE,
  autoDeleteOn,
  formatMinutes,
  isMonthName,
  monthName,
  todayIn,
  warnFrom,
} from '@tally/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  api,
  ApiError,
  download,
  type Counts,
  type ListEntry,
  type MonthDetail,
  type MonthSummary,
  type MonthTicket,
  type TicketStatus,
  stuck,
  unfinished,
  useMonth,
  useMonths,
  useProgress,
  useWaitingCount,
} from '../api.ts';
import { dayOf } from '../review/flags.tsx';
import { ConfirmDialog, REMOVE } from '../review/Review.tsx';
import { ErrorMessage, Page, dateInIsrael } from './simple.tsx';

const STATUS: Record<TicketStatus, string> = {
  processing: 'Being read',
  verified: 'Ready',
  needs_review: 'To check',
  needs_manual_entry: 'To type in',
  excluded: 'Removed',
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export { monthName };
/** Removed tickets are left out of the month's count. */
const total = (c: Counts) => c.processing + c.verified + c.needs_review + c.needs_manual_entry;
const needReview = (c: Counts) => c.needs_review + c.needs_manual_entry;

// The month's two files, as the server names them (6.2, 6.3).
const mm = (m: MonthSummary) => `${m.year}-${String(m.month).padStart(2, '0')}`;
const saveExcel = (m: MonthSummary) => download(`/api/months/${m.id}/excel`, `hours-${mm(m)}.xlsx`);
const saveZip = (m: MonthSummary) => download(`/api/months/${m.id}/pdfs`, `tickets-${mm(m)}.zip`);

/** From day 50, an open month is about to be deleted automatically (6.1). */
function DeleteWarning({ m }: { m: MonthSummary }) {
  if (m.status !== 'open' || todayIn(AGENCY_TIME_ZONE) < warnFrom(m)) return null;
  return (
    <Alert severity="warning" sx={{ my: 1 }}>
      {monthName(m)} will be deleted automatically on {dayOf(`${autoDeleteOn(m)}T00:00:00Z`)}.
      Download its files and close it before then.
    </Alert>
  );
}

/** "Page 3 was", "Pages 2 and 5 were": pages counted from 1, as the person sees them. */
function pageList(pages: number[]) {
  const n = pages.map((p) => p + 1);
  if (n.length === 1) return `Page ${n[0]} was`;
  return `Pages ${n.slice(0, -1).join(', ')} and ${n.at(-1)} were`;
}

/** One line per upload still being read, under a heading; the finished ones as one count. */
export function UploadsProgress() {
  const progress = useProgress();
  const client = useQueryClient();
  // The person added the pages again (D77): the notice goes, and the close warning with it.
  const rescanned = useMutation({
    mutationFn: (id: string) => api(`/api/progress/${id}/rescanned`, 'POST'),
    onSuccess: () => client.invalidateQueries({ queryKey: ['progress'] }),
  });
  if (progress.error)
    return <ErrorMessage message={progress.error.message} retry={() => void progress.refetch()} />;
  const uploads = progress.data ?? [];
  const done = uploads.filter(
    (u) => !unfinished(u) && !stuck(u) && !u.failedPages.length && !u.mixedPages.length,
  ).length;
  const lines = uploads.filter(
    (u) => unfinished(u) || stuck(u) || u.failedPages.length > 0 || u.mixedPages.length > 0,
  );
  if (uploads.length === 0) return null;
  return (
    <Box sx={{ mt: 1 }}>
      {lines.length > 0 && (
        <Typography component="h2" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
          Your uploads
        </Typography>
      )}
      <List dense disablePadding>
        {lines.map((u) => {
          // Tickets, not pages: a page holds up to 4 Tally tickets (D71).
          const all = Object.values(u.tickets).reduce((a, b) => a + b, 0);
          const read = all - u.tickets.processing;
          const state = stuck(u)
            ? 'Reading this upload stopped. Tell your admin.'
            : u.splitting
              ? 'getting the pages ready to read…'
              : unfinished(u)
                ? `reading: ${read} of ${plural(all, 'ticket')} done.`
                : all > 0
                  ? 'read.'
                  : 'nothing read.';
          const failed = u.failedPages.length
            ? `${plural(u.failedPages.length, 'page')} could not be opened: scan them again.`
            : '';
          return (
            <ListItem key={u.id} disableGutters sx={{ display: 'block' }}>
              <Typography>
                <bdi>{u.filename}</bdi>: {[state, failed].filter(Boolean).join(' ')}
              </Typography>
              {u.mixedPages.length > 0 && (
                <Alert severity="warning" sx={{ mt: 0.5 }}>
                  {pageList(u.mixedPages)} not read: Tally found a Tally ticket and something else
                  on the same page, such as another ticket or a damaged Tally ticket. Scan the Tally
                  tickets again on their own, and put the other or damaged ticket on a page of its
                  own: it will wait for you to type it in.
                </Alert>
              )}
              {(u.mixedPages.length > 0 || u.failedPages.length > 0) && (
                <Button
                  size="small"
                  disabled={rescanned.isPending}
                  onClick={() => rescanned.mutate(u.id)}
                  aria-label={`I added the new scan of ${u.filename}`}
                >
                  I added the new scan
                </Button>
              )}
            </ListItem>
          );
        })}
      </List>
      {rescanned.error && <Typography color="error">{rescanned.error.message}</Typography>}
      {done > 0 && <Typography>{plural(done, 'upload')} fully read.</Typography>}
    </Box>
  );
}

/** Where a month stands, as one rubber stamp (the official-form look, D63). */
type StampState = 'open' | 'checked' | 'closing' | 'closed';
function stampOf(m: MonthSummary): StampState {
  if (m.status !== 'open') return m.status;
  const done = needReview(m.tickets) === 0 && m.tickets.processing === 0 && total(m.tickets) > 0;
  return done ? 'checked' : 'open';
}
const STAMP: Record<StampState, { label: string; color: string }> = {
  open: { label: 'Open', color: 'primary.main' },
  checked: { label: 'Checked', color: 'success.main' },
  closing: { label: 'Closing', color: 'text.secondary' },
  closed: { label: 'Closed', color: 'text.secondary' },
};

function Stamp({ m }: { m: MonthSummary }) {
  const s = STAMP[stampOf(m)];
  return (
    <Box
      component="span"
      sx={{
        flex: 'none',
        border: '2.5px solid',
        borderColor: s.color,
        color: s.color,
        borderRadius: 1,
        px: 1.25,
        fontSize: 14,
        lineHeight: '26px',
        fontWeight: 800,
        letterSpacing: '0.12em',
        textTransform: 'uppercase',
        transform: 'rotate(-4deg)',
      }}
    >
      {s.label}
    </Box>
  );
}

/** The month's counts in one ruled row; the number to act on is the largest. */
function Fields({ items }: { items: { label: string; value: ReactNode; act?: boolean }[] }) {
  return (
    <Box
      component="dl"
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: `repeat(${items.length}, 1fr)` },
        borderTop: 1,
        borderColor: 'divider',
        m: 0,
        mt: 2,
      }}
    >
      {items.map((f, i) => (
        <Box
          key={f.label}
          sx={{
            pt: 1.5,
            pr: 2,
            // Two to a row on a phone, all in one row from tablet width.
            pl: { xs: i % 2 ? 2 : 0, sm: i ? 2 : 0 },
            borderLeft: { xs: i % 2 ? 1 : 0, sm: i ? 1 : 0 },
            borderColor: 'divider',
          }}
        >
          <Typography component="dt" variant="body2" color="text.secondary">
            {f.label}
          </Typography>
          <Typography
            component="dd"
            sx={{
              m: 0,
              fontSize: f.act ? 34 : 22,
              fontWeight: f.act ? 700 : 500,
              lineHeight: 1.25,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {f.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

/** One plain sentence: what this month needs next. */
function nextStep(m: MonthSummary) {
  if (m.status === 'closed')
    return `Closed on ${dateInIsrael(m.closedAt!)}. Only its summary is kept.`;
  if (m.status === 'closing') return 'Being closed: its tickets and scans are being deleted.';
  const toCheck = needReview(m.tickets);
  if (toCheck > 0) return `${plural(toCheck, 'ticket')} to check before the Excel is complete.`;
  if (m.tickets.processing > 0) return 'Tickets are still being read. Nothing to check yet.';
  if (total(m.tickets) === 0) return 'No tickets yet.';
  return 'Every ticket is checked. Download the files, then close the month.';
}

function MonthCard({ m, label }: { m: MonthSummary; label: string }) {
  const closed = m.status === 'closed';
  return (
    <Paper component="section" aria-label={monthName(m)} sx={{ p: 3, mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" component="h2">
            {monthName(m)}
          </Typography>
          <Typography color="text.secondary">{label}</Typography>
        </Box>
        <Stamp m={m} />
      </Box>
      <Typography sx={{ mt: 1.5 }}>{nextStep(m)}</Typography>
      <DeleteWarning m={m} />
      {closed ? (
        <Fields
          items={[
            { label: 'Ready tickets', value: m.summaryTicketCount ?? 0 },
            { label: 'Hours', value: formatMinutes(m.summaryTotalMinutes ?? 0) },
          ]}
        />
      ) : (
        <>
          <Fields
            items={[
              { label: 'To check', value: needReview(m.tickets), act: true },
              { label: 'Ready', value: m.tickets.verified },
              { label: 'Being read', value: m.tickets.processing },
              { label: 'All tickets', value: total(m.tickets) },
            ]}
          />
          <Button variant="contained" component={Link} to={`/months/${m.id}`} sx={{ mt: 2.5 }}>
            Open {monthName(m)}
          </Button>
        </>
      )}
    </Paper>
  );
}

/** Tickets read without a date, and other tickets not yet typed in, belong to no month (D45, D76). */
export function WaitingForDate() {
  const review = useWaitingCount('needs_review');
  const manual = useWaitingCount('needs_manual_entry');
  const waiting = (review.data?.total ?? 0) + (manual.data?.total ?? 0);
  const error = review.error ?? manual.error;
  if (error)
    return (
      <ErrorMessage
        message={error.message}
        retry={() => void Promise.all([review.refetch(), manual.refetch()])}
      />
    );
  if (waiting === 0) return null;
  return (
    <Box
      role="note"
      sx={{
        p: 2.5,
        display: 'flex',
        gap: 2,
        alignItems: 'center',
        flexWrap: 'wrap',
        bgcolor: '#fff7e6',
        border: '1px solid #e8c77a',
        borderRadius: 1,
      }}
    >
      <Typography sx={{ flex: 1, minWidth: 220 }}>
        {waiting === 1 ? '1 ticket is' : `${waiting} tickets are`} in no month yet: the date could
        not be read, or {waiting === 1 ? 'it waits' : 'they wait'} for you to type{' '}
        {waiting === 1 ? 'it' : 'them'} in.
      </Typography>
      <Button variant="outlined" component={Link} to="/review?month=none">
        Check {waiting === 1 ? 'it' : 'them'}
      </Button>
    </Box>
  );
}

const newest = (a: MonthSummary, b: MonthSummary) => b.year - a.year || b.month - a.month;

/** The months page (T5.2; was Home, D63): the current and previous month. */
export function Months() {
  const months = useMonths();
  const shown = [...(months.data ?? [])].sort(newest).slice(0, 2);
  return (
    <Box sx={{ maxWidth: 860 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 3 }}>
        Your months
      </Typography>
      {months.error ? (
        <ErrorMessage message={months.error.message} retry={() => void months.refetch()} />
      ) : months.isPending ? (
        <Typography>Loading the months…</Typography>
      ) : shown.length === 0 ? (
        <Paper
          sx={{ p: 3, mb: 2.5, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Typography sx={{ flex: 1, minWidth: 240 }}>
            No months yet. Add the first scans: Tally reads each ticket and files it under the month
            written on it.
          </Typography>
          <Button variant="contained" component={Link} to="/">
            Add tickets
          </Button>
        </Paper>
      ) : (
        shown.map((m, i) => (
          <MonthCard key={m.id} m={m} label={i === 0 ? 'Current month' : 'Previous month'} />
        ))
      )}
      <WaitingForDate />
    </Box>
  );
}

/** On the main page (T5.2): what is waiting for a person, each with the way to it. */
export function WhatWaits() {
  const months = useMonths();
  if (months.error)
    return <ErrorMessage message={months.error.message} retry={() => void months.refetch()} />;
  const toCheck = [...(months.data ?? [])]
    .filter((m) => m.status === 'open' && needReview(m.tickets) > 0)
    .sort(newest);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {toCheck.map((m) => (
        <Paper
          key={m.id}
          role="note"
          sx={{ px: 2.5, py: 1.5, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Typography sx={{ flex: 1, minWidth: 220 }}>
            <b>{monthName(m)}</b>: {plural(needReview(m.tickets), 'ticket')} to check
          </Typography>
          <Button variant="outlined" component={Link} to={`/months/${m.id}`}>
            Open {monthName(m)}
          </Button>
        </Paper>
      ))}
      <WaitingForDate />
    </Box>
  );
}

/** A numbered section of the month page: the order is the order of the work. */
function Section(props: { n: number; title: string; children: ReactNode }) {
  return (
    <Paper component="section" aria-label={props.title} sx={{ p: 3, mb: 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
        <Box
          aria-hidden
          sx={{
            width: 30,
            height: 30,
            border: '1.5px solid',
            borderColor: 'primary.main',
            borderRadius: 0.5,
            display: 'grid',
            placeItems: 'center',
            fontWeight: 700,
            color: 'primary.main',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {props.n}
        </Box>
        <Typography variant="h6" component="h2">
          {props.title}
        </Typography>
      </Box>
      {props.children}
    </Paper>
  );
}

const Actions = ({ children }: { children: ReactNode }) => (
  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>{children}</Box>
);

function TicketRows(props: {
  name: string;
  tickets: MonthTicket[];
  monthId: string;
  onRemove: (t: MonthTicket) => void;
}) {
  const { name, tickets } = props;
  return tickets.map((t, i) => (
    <TableRow key={t.id}>
      {i === 0 && (
        <TableCell rowSpan={tickets.length} dir="auto">
          {name}
        </TableCell>
      )}
      <TableCell>{dayOf(t.shiftDate)}</TableCell>
      <TableCell>{t.totalMinutes === null ? '—' : formatMinutes(t.totalMinutes)}</TableCell>
      <TableCell>{STATUS[t.status]}</TableCell>
      <TableCell>
        <Button
          size="small"
          component={Link}
          to={`/months/${props.monthId}/check/${t.id}`}
          aria-label={`Open ${name}, ${dayOf(t.shiftDate)}`}
        >
          Open
        </Button>
        {/* Removing a typed-in ticket removes all its shifts (D68): only in its form. */}
        {!t.freeForm && (
          <Button
            size="small"
            color="error"
            onClick={() => props.onRemove(t)}
            aria-label={`Remove ${name}, ${dayOf(t.shiftDate)}`}
          >
            Remove
          </Button>
        )}
      </TableCell>
    </TableRow>
  ));
}

/** The search box matches a name, a workplace or a date, as shown on the page. */
const matches = (search: string, ...texts: string[]) =>
  texts.some((x) => x.toLowerCase().includes(search.trim().toLowerCase()));

/** Hours from the separate morning source, typed per place (D66): only the Excel's בוקר column. */
function MorningHours({ m }: { m: MonthDetail }) {
  const client = useQueryClient();
  const list = useQuery<ListEntry[], ApiError>({
    queryKey: ['lists', 'workplace'],
    queryFn: () => api('/api/lists/workplace'),
  });
  const [place, setPlace] = useState('');
  const [hours, setHours] = useState('');
  const refresh = () => void client.invalidateQueries({ queryKey: ['months'] });
  const add = useMutation({
    mutationFn: () => api(`/api/months/${m.id}/morning`, 'POST', { place, hours }),
    onSuccess: () => {
      setHours('');
      refresh();
    },
  });
  const [removing, setRemoving] = useState<MonthDetail['morning'][number] | null>(null);
  const remove = useMutation({
    mutationFn: (entry: string) => api(`/api/months/${m.id}/morning/${entry}`, 'DELETE'),
    onSettled: () => {
      setRemoving(null);
      refresh();
    },
  });
  // The workplace list's places and the month's own, each once.
  const choices = [
    ...new Set([...(list.data ?? []).map((e) => e.name), ...m.workplaces.map((w) => w.name)]),
  ].sort((a, b) => a.localeCompare(b));
  const asHours = (minutes: number) =>
    `${minutes / 60} hours (${Math.floor(minutes / 60)} h ${minutes % 60} min)`;
  return (
    <Section n={2} title="Add morning hours">
      <Typography>
        Hours from the morning list, which has no tickets. They go in the Excel's בוקר column, next
        to their workplace, and are deleted when the month is closed.
      </Typography>
      {m.morning.length > 0 && (
        <List dense>
          {m.morning.map((e) => (
            <ListItem
              key={e.id}
              secondaryAction={
                <Button color="error" disabled={remove.isPending} onClick={() => setRemoving(e)}>
                  Remove
                </Button>
              }
            >
              <span dir="auto">{e.place}</span>: {asHours(e.minutes)}
            </ListItem>
          ))}
        </List>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove these morning hours?"
        text={
          removing && (
            <>
              <span dir="auto">{removing.place}</span>: {asHours(removing.minutes)}. They leave the
              Excel's בוקר column.
            </>
          )
        }
        confirm="Remove"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      />
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start', mt: 2 }}>
        <TextField
          select
          label="Workplace"
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          sx={{ minWidth: 240 }}
        >
          {choices.map((c) => (
            <MenuItem key={c} value={c} dir="auto">
              {c}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="Hours, e.g. 37.5"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          slotProps={{ htmlInput: { inputMode: 'decimal', dir: 'ltr' } }}
          sx={{ width: 180 }}
        />
        <Button
          variant="contained"
          disabled={!place || !hours.trim() || add.isPending}
          onClick={() => add.mutate()}
          sx={{ mt: 1 }}
        >
          Add
        </Button>
      </Box>
      {(add.error || remove.error) && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {(add.error ?? remove.error)!.message}
        </Alert>
      )}
    </Section>
  );
}

export function Month() {
  const { id } = useParams();
  const month = useMonth(id!);
  // Other open months are reached from here, not Home (Liam, D63).
  const months = useMonths();
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState<MonthTicket | null>(null);
  const remove = useMutation({
    mutationFn: (t: MonthTicket) =>
      api(`/api/tickets/${t.id}/exclude`, 'POST', { version: t.version }),
    onSettled: () => {
      setRemoving(null);
      void client.invalidateQueries({ queryKey: ['months'] });
    },
  });
  const excel = useMutation({ mutationFn: () => saveExcel(month.data!) });
  const [closing, setClosing] = useState(false);
  const [typed, setTyped] = useState('');
  const [fresh, setFresh] = useState(true);
  // Pages not read belong to no month yet, so any of them may be this month's hours (D77).
  const unread = (useProgress().data ?? []).reduce(
    (n, u) => n + u.mixedPages.length + u.failedPages.length,
    0,
  );
  // Close (Liam, Q15): with the box ticked, the final files are downloaded first, and the month is
  // closed only if both arrived, so the files kept are the month as it is closed.
  const close = useMutation({
    mutationFn: async () => {
      const m = month.data!;
      if (fresh) {
        await saveExcel(m);
        await saveZip(m);
      }
      await api(`/api/months/${m.id}/close`, 'POST', { name: typed });
    },
    onSuccess: () => {
      setClosing(false);
      void client.invalidateQueries({ queryKey: ['months'] });
    },
  });
  // All the workplace PDFs in one ZIP, or one workplace's PDF (6.3).
  const pdfs = useMutation({
    mutationFn: (w?: { groupId: string; name: string }) => {
      const m = month.data!;
      return w
        ? download(`/api/months/${m.id}/pdfs?workplace=${w.groupId}`, `${w.name}.pdf`)
        : saveZip(m);
    },
  });
  if (month.error)
    return <ErrorMessage message={month.error.message} retry={() => void month.refetch()} />;
  if (!month.data) return <Typography>Loading the month…</Typography>;
  const m = month.data;
  // A closed month keeps only its summary (6.4); one being closed shows nothing to act on.
  if (m.status === 'closed') {
    return (
      <Page title={monthName(m)}>
        <Typography>
          Closed on {dateInIsrael(m.closedAt!)}. Its tickets and scans were deleted; the summary is
          kept: {plural(m.summaryTicketCount ?? 0, 'ready ticket')},{' '}
          {formatMinutes(m.summaryTotalMinutes ?? 0)} hours.
        </Typography>
      </Page>
    );
  }
  if (m.status === 'closing') {
    return (
      <Page title={monthName(m)}>
        <Typography>
          This month is being closed: its tickets and scans are being deleted.
        </Typography>
      </Page>
    );
  }
  const listed = m.workplaces.reduce(
    (n, w) => n + w.unnamed.length + w.rows.reduce((r, row) => r + row.tickets.length, 0),
    0,
  );
  // Tickets join a workplace once the month is sorted after reading (D45).
  const unsorted = total(m.tickets) - listed;
  const places = m.workplaces
    .map((w) => {
      const keep = (name: string) => (t: MonthTicket) =>
        !search || matches(search, name, w.name, dayOf(t.shiftDate));
      return {
        ...w,
        ready: w.rows.some((r) => r.tickets.some((t) => t.status === 'verified')),
        rows: w.rows
          .map((r) => ({ ...r, tickets: r.tickets.filter(keep(r.name)) }))
          .filter((r) => r.tickets.length > 0),
        unnamed: w.unnamed.filter(keep('')),
      };
    })
    .filter((w) => w.rows.length + w.unnamed.length > 0);
  const toCheck = needReview(m.tickets);
  const others = (months.data ?? [])
    .filter((o) => o.status !== 'closed' && o.id !== m.id)
    .sort(newest);
  return (
    <Box sx={{ maxWidth: 860 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Typography variant="h4" component="h1">
          {monthName(m)}
        </Typography>
        <Stamp m={m} />
      </Box>
      <Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>
        {nextStep(m)}
      </Typography>
      {others.length > 0 && (
        <Typography sx={{ mb: 2 }}>
          Also open:{' '}
          {others.map((o, i) => (
            <span key={o.id}>
              {i > 0 && ', '}
              <Link to={`/months/${o.id}`}>{monthName(o)}</Link>
              {needReview(o.tickets) > 0 && ` (${needReview(o.tickets)} to check)`}
            </span>
          ))}
        </Typography>
      )}
      <DeleteWarning m={m} />
      <Section n={1} title="Check the tickets">
        <Typography>
          {toCheck > 0
            ? `${plural(toCheck, 'ticket')} to check. Until checked, they are left out of the downloads.`
            : m.tickets.processing > 0
              ? `${m.tickets.processing} still being read. Nothing to check yet.`
              : 'Every ticket is checked.'}
        </Typography>
        {m.questions.length > 0 && (
          <Typography sx={{ mt: 1 }}>
            {plural(m.questions.length, 'workplace question')} to answer: until then their tickets
            are left out of the downloads.
          </Typography>
        )}
        {m.notes.rate57Unticked.map((n) => (
          <Alert key={n.ticketId} severity="info" sx={{ mt: 1 }}>
            {n.name} at {n.place} is on the 57 list, but this ticket is not ticked 57.{' '}
            <Link to={`/months/${m.id}/check/${n.ticketId}`}>Open the ticket</Link>
          </Alert>
        ))}
        {m.notes.sameName.map((n) => (
          <Alert key={n.place + n.name} severity="info" sx={{ mt: 1 }}>
            At {n.place}, the name {n.name} is written in different ways on its tickets. If they are
            two people, give them different names in English.
          </Alert>
        ))}
        {unsorted > 0 && (
          <Typography sx={{ mt: 1 }}>
            {unsorted === 1 ? '1 ticket is' : `${unsorted} tickets are`} not sorted into a workplace
            yet.
          </Typography>
        )}
        <Actions>
          {toCheck > 0 && (
            <Button variant="contained" component={Link} to={`/months/${m.id}/check`}>
              Check next
            </Button>
          )}
          {m.questions.length > 0 && (
            <Button variant="outlined" component={Link} to="/workplaces">
              Answer workplace questions
            </Button>
          )}
        </Actions>
      </Section>
      {m.status === 'open' && (
        <>
          <MorningHours m={m} />
          <Section n={3} title="Download the files">
            <Typography>
              {plural(m.tickets.verified, 'ticket')} ready for the Excel
              {m.tickets.excluded > 0 && `; ${m.tickets.excluded} removed`}. Tickets still to check
              are left out.
            </Typography>
            <Actions>
              <Button variant="contained" disabled={excel.isPending} onClick={() => excel.mutate()}>
                Download Excel
              </Button>
              <Button
                variant="outlined"
                disabled={pdfs.isPending}
                onClick={() => pdfs.mutate(undefined)}
              >
                Workplace PDFs
              </Button>
            </Actions>
            {excel.error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {excel.error.message}
              </Alert>
            )}
            {pdfs.error && !pdfs.variables && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {pdfs.error.message}
              </Alert>
            )}
          </Section>
          <Section n={4} title="Close the month">
            <Typography>
              When the files are downloaded and sent, close the month. Its tickets and scans are
              deleted for good; only a summary is kept.
            </Typography>
            <Actions>
              <Button
                variant="outlined"
                color="error"
                onClick={() => {
                  setTyped('');
                  setFresh(true);
                  close.reset();
                  setClosing(true);
                }}
              >
                Close month
              </Button>
            </Actions>
          </Section>
        </>
      )}
      <Paper component="section" aria-label="All tickets" sx={{ p: 3 }}>
        <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
          All tickets ({total(m.tickets)})
        </Typography>
        {remove.error && <Alert severity="error">{remove.error.message}</Alert>}
        <TextField
          label="Search by name, workplace or date"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          size="small"
          fullWidth
          slotProps={{ htmlInput: { dir: 'auto' } }}
        />
        {search && places.length === 0 && (
          <Typography sx={{ mt: 2 }}>No ticket matches.</Typography>
        )}
        {places.map((w) => (
          <Box key={w.groupId} sx={{ mt: 3 }}>
            <Typography variant="h6" component="h3" dir="auto">
              {w.name}
            </Typography>
            {m.status === 'open' && w.ready && (
              <Button
                size="small"
                aria-label={`Download PDF for ${w.name}`}
                disabled={pdfs.isPending}
                onClick={() => pdfs.mutate(w)}
              >
                Download PDF
              </Button>
            )}
            {pdfs.error && pdfs.variables?.groupId === w.groupId && (
              <Alert severity="error">{pdfs.error.message}</Alert>
            )}
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Hours</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {w.rows.map((r) => (
                  <TicketRows
                    key={r.name}
                    name={r.name}
                    tickets={r.tickets}
                    monthId={m.id}
                    onRemove={setRemoving}
                  />
                ))}
                {w.unnamed.length > 0 && (
                  <TicketRows
                    name="Name not confirmed yet"
                    tickets={w.unnamed}
                    monthId={m.id}
                    onRemove={setRemoving}
                  />
                )}
              </TableBody>
            </Table>
          </Box>
        ))}
      </Paper>
      <ConfirmDialog
        open={removing !== null}
        {...REMOVE}
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!)}
        onClose={() => setRemoving(null)}
      />
      <Dialog open={closing} onClose={() => setClosing(false)} aria-labelledby="close-title">
        <DialogTitle id="close-title">Close {monthName(m)}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Closing deletes this month's tickets and scans for good; only a summary is kept. Type
            the month's name to close it.
          </DialogContentText>
          {needReview(m.tickets) > 0 && (
            <Alert severity="warning" sx={{ my: 1 }}>
              {plural(needReview(m.tickets), 'ticket')} still to check: check or remove them first.
            </Alert>
          )}
          {unread > 0 && (
            <Alert severity="warning" sx={{ my: 1 }}>
              {plural(unread, 'scanned page')} could not be read (see Add tickets). If any is from
              this month, scan it again and check it before closing.
            </Alert>
          )}
          <FormControlLabel
            control={<Checkbox checked={fresh} onChange={(e) => setFresh(e.target.checked)} />}
            label="Download the final Excel and workplace PDFs now"
          />
          <Typography variant="body2" sx={{ mb: 2 }}>
            Untick only if you already have the latest files.
          </Typography>
          <TextField
            label={`Type ${monthName(m)}`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            size="small"
            fullWidth
            autoFocus
          />
          {close.error && (
            <Alert
              severity="error"
              action={
                // Tickets with no date wait outside every month, on the check screen (D69).
                /no date yet/.test(close.error.message) && (
                  <Button color="inherit" component={Link} to="/review">
                    Show them
                  </Button>
                )
              }
            >
              {close.error.message}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setClosing(false)}>Cancel</Button>
          <Button
            color="error"
            disabled={!isMonthName(typed, m) || close.isPending}
            onClick={() => close.mutate()}
          >
            Close month
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
