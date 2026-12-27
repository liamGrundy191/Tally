// The months page, and the parts of a month the other pages show too (section 9).
import { Alert, Box, Button, Paper, Typography } from '@mui/material';
import {
  AGENCY_TIME_ZONE,
  autoDeleteOn,
  formatMinutes,
  monthName,
  todayIn,
  warnFrom,
} from '@tally/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { type Counts, type MonthSummary, useMonths, useWaitingCount } from '../api.ts';
import { dayOf } from '../review/flags.tsx';
import { ErrorMessage, dateInIsrael, plural } from './simple.tsx';

/** Removed tickets are left out of the month's count. */
export const total = (c: Counts) =>
  c.processing + c.verified + c.needs_review + c.needs_manual_entry;
export const needReview = (c: Counts) => c.needs_review + c.needs_manual_entry;

/** From day 50, an open month is about to be deleted automatically (6.1). */
export function DeleteWarning({ m }: { m: MonthSummary }) {
  if (m.status !== 'open' || todayIn(AGENCY_TIME_ZONE) < warnFrom(m)) return null;
  return (
    <Alert severity="warning" sx={{ my: 1 }}>
      {monthName(m)} will be deleted automatically on {dayOf(`${autoDeleteOn(m)}T00:00:00Z`)}.
      Download its files and close it before then.
    </Alert>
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

export function Stamp({ m }: { m: MonthSummary }) {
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
export function nextStep(m: MonthSummary) {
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

export const newest = (a: MonthSummary, b: MonthSummary) => b.year - a.year || b.month - a.month;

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
