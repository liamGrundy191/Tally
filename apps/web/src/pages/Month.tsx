// One month's page: check, answer, download, close, in the order of the work (section 9, D63).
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
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { formatMinutes, isMonthName, monthName } from '@tally/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  api,
  download,
  type MonthSummary,
  type MonthTicket,
  type TicketStatus,
  useMonth,
  useMonths,
  useProgress,
} from '../api.ts';
import { dayOf } from '../review/flags.tsx';
import { REMOVE } from '../review/Review.tsx';
import { MonthPlaces } from './MonthPlaces.tsx';
import { DeleteWarning, Stamp, needReview, newest, nextStep, total } from './Months.tsx';
import { ConfirmDialog, ErrorMessage, Page, dateInIsrael, plural } from './simple.tsx';

const STATUS: Record<TicketStatus, string> = {
  processing: 'Being read',
  verified: 'Ready',
  needs_review: 'To check',
  needs_manual_entry: 'To type in',
  excluded: 'Removed',
};

// The month's two files, as the server names them (6.2, 6.3).
const mm = (m: MonthSummary) => `${m.year}-${String(m.month).padStart(2, '0')}`;
const saveExcel = (m: MonthSummary) => download(`/api/months/${m.id}/excel`, `hours-${mm(m)}.xlsx`);
const saveZip = (m: MonthSummary) => download(`/api/months/${m.id}/pdfs`, `tickets-${mm(m)}.zip`);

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
        {m.notes.boxUnticked.map((n) => (
          <Alert key={n.ticketId} severity="info" sx={{ mt: 1 }}>
            {n.name} at <bdi>{n.place}</bdi> is on the{' '}
            {n.boxes.length === 1
              ? `${n.boxes[0]} list`
              : `${n.boxes.slice(0, -1).join(', ')} and ${n.boxes.at(-1)} lists`}
            , but this ticket is not ticked {n.boxes.length === 1 ? 'with it' : 'with any of them'}.{' '}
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
            <Button variant="outlined" component={Link} to={`/months/${m.id}#places`}>
              Answer workplace questions
            </Button>
          )}
        </Actions>
      </Section>
      {m.status === 'open' && (
        <>
          <Section n={2} title="Workplaces">
            <MonthPlaces id={m.id} />
          </Section>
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
