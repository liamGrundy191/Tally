// The uploads still being read (section 8), under the upload form.
import { Alert, Box, Button, List, ListItem, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, stuck, unfinished, useProgress } from '../api.ts';
import { ErrorMessage, plural } from './simple.tsx';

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
