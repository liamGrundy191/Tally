// The Settings page (D79): the spelling lists and the ticket boxes. What is about one month (its
// workplace questions) is on that month's page.
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import { boxSchema } from '@tally/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { type ApiError, type TicketBox, api } from '../api.ts';
import { ConfirmDialog } from '../review/Review.tsx';
import { ListEditor, Lists } from './Lists.tsx';
import { ErrorMessage, Page } from './simple.tsx';

export function Settings() {
  return (
    <Page title="Settings">
      <Typography variant="h5" component="h2" gutterBottom>
        Spelling lists
      </Typography>
      <Lists />
      <Typography variant="h5" component="h2" gutterBottom sx={{ mt: 4 }}>
        Ticket boxes
      </Typography>
      <Boxes />
    </Page>
  );
}

function Boxes() {
  const client = useQueryClient();
  const boxes = useQuery<TicketBox[], ApiError>({
    queryKey: ['boxes'],
    queryFn: () => api('/api/boxes'),
  });
  const done = (saved: TicketBox[]) => client.setQueryData(['boxes'], saved);
  if (boxes.error)
    return <ErrorMessage message={boxes.error.message} retry={() => void boxes.refetch()} />;
  if (!boxes.data) return <Typography>Loading the boxes…</Typography>;
  return (
    <Box>
      <Typography sx={{ mb: 2 }}>
        A box on every ticket, such as 57 rate or Morning. A ticket can have one box at most. Its
        hours go in their own rows below the workplace&apos;s total, and in the box&apos;s own
        column on the totals sheet. Each box has a list of workers and their places: a ticket of a
        worker on a box&apos;s list always comes to you to check, with the box ticked for you. You
        decide on each ticket. Changing a list never changes tickets already checked.
      </Typography>
      {boxes.data.map((b) => (
        <BoxSettings key={b.id} box={b} onSaved={done} />
      ))}
      <AddBox onSaved={done} />
    </Box>
  );
}

/** A box's name and Excel heading, as typed, with the first problem the server would find. */
function NameFields(props: {
  name: string;
  heading: string;
  setName: (s: string) => void;
  setHeading: (s: string) => void;
  idPrefix: string;
}) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ my: 1 }}>
      <TextField
        id={`${props.idPrefix}-name`}
        label="Name on the ticket"
        value={props.name}
        onChange={(e) => props.setName(e.target.value)}
        slotProps={{ htmlInput: { dir: 'auto', maxLength: 30 } }}
      />
      <TextField
        id={`${props.idPrefix}-heading`}
        label="Excel column heading"
        value={props.heading}
        onChange={(e) => props.setHeading(e.target.value)}
        slotProps={{ htmlInput: { dir: 'auto', maxLength: 20 } }}
      />
    </Stack>
  );
}

const problem = (name: string, heading: string) => {
  const r = boxSchema.safeParse({ name, heading });
  return r.success ? null : r.error.issues[0]!.message;
};

function AddBox({ onSaved }: { onSaved: (b: TicketBox[]) => void }) {
  const [name, setName] = useState('');
  const [heading, setHeading] = useState('');
  const add = useMutation<TicketBox[], ApiError>({
    mutationFn: () => api('/api/boxes', 'POST', { name, heading }),
    onSuccess: (saved) => {
      onSaved(saved);
      setName('');
      setHeading('');
    },
  });
  const typed = name.trim() !== '' || heading.trim() !== '';
  const wrong = typed ? problem(name, heading) : null;
  return (
    <Box sx={{ mt: 3 }}>
      <Typography variant="h6" component="h3">
        Add a box
      </Typography>
      <NameFields
        name={name}
        heading={heading}
        setName={setName}
        setHeading={setHeading}
        idPrefix="new-box"
      />
      {wrong && <Typography color="error">{wrong}</Typography>}
      {add.error && <Alert severity="error">{add.error.message}</Alert>}
      <Button
        variant="outlined"
        disabled={!typed || wrong !== null || add.isPending}
        onClick={() => add.mutate()}
      >
        Add the box
      </Button>
    </Box>
  );
}

function BoxSettings({ box, onSaved }: { box: TicketBox; onSaved: (b: TicketBox[]) => void }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(box.name);
  const [heading, setHeading] = useState(box.heading);
  const [deleting, setDeleting] = useState(false);
  const rename = useMutation<TicketBox[], ApiError>({
    mutationFn: () => api(`/api/boxes/${box.id}`, 'PUT', { name, heading }),
    onSuccess: (saved) => {
      onSaved(saved);
      setEditing(false);
    },
  });
  const remove = useMutation<unknown, ApiError>({
    mutationFn: () => api(`/api/boxes/${box.id}`, 'DELETE'),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['boxes'] }),
    onSettled: () => setDeleting(false),
  });
  const wrong = editing ? problem(name, heading) : null;
  return (
    <Box sx={{ mb: 3, borderTop: 1, borderColor: 'divider', pt: 2 }}>
      {editing ? (
        <>
          <NameFields
            name={name}
            heading={heading}
            setName={setName}
            setHeading={setHeading}
            idPrefix={`box-${box.id}`}
          />
          {wrong && <Typography color="error">{wrong}</Typography>}
          {rename.error && <Alert severity="error">{rename.error.message}</Alert>}
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              disabled={wrong !== null || rename.isPending}
              onClick={() => rename.mutate()}
            >
              Save
            </Button>
            <Button
              onClick={() => {
                setEditing(false);
                setName(box.name);
                setHeading(box.heading);
                rename.reset();
              }}
            >
              Cancel
            </Button>
          </Stack>
        </>
      ) : (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="h6" component="h3">
            <bdi>{box.name}</bdi>
          </Typography>
          <Typography color="text.secondary">
            Excel column <bdi>{box.heading}</bdi>
          </Typography>
          <Button
            size="small"
            onClick={() => {
              // From the box as it is now: it may have been renamed elsewhere meanwhile.
              setName(box.name);
              setHeading(box.heading);
              setEditing(true);
            }}
          >
            Rename
          </Button>
          <Button size="small" color="error" onClick={() => setDeleting(true)}>
            Delete
          </Button>
        </Stack>
      )}
      {remove.error && <Alert severity="error">{remove.error.message}</Alert>}
      <ListEditor
        kind="box"
        title={`${box.name} list`}
        saved={box.entries}
        keeps={`Tickets already checked keep their ${box.name} box as it is.`}
        intro={
          <Typography color="text.secondary">
            One line per worker: the name in English, as in the Excel, then each place they work at
            (<code dir="ltr">Avi Cohen = משק ברזלי</code>).
          </Typography>
        }
        save={async (text) => onSaved(await api(`/api/boxes/${box.id}/list`, 'PUT', { text }))}
      />
      <ConfirmDialog
        open={deleting}
        title={`Delete the ${box.name} box?`}
        text={`Its column leaves the Excel. A box that tickets use cannot be deleted.`}
        confirm="Delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleting(false)}
      />
    </Box>
  );
}
