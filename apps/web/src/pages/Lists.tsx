// The lists that help reading (5.4), on the Settings page (D79). One workplace list and one names
// list, shared by every month (D42); the same editor edits each ticket box's list.
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material';
import {
  LIST_KINDS,
  type ListKind,
  MAX_LIST_ENTRIES,
  MAX_LIST_LINE,
  parseList,
} from '@tally/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { api, type ApiError, type ListEntry } from '../api.ts';
import { ConfirmDialog } from '../review/Review.tsx';
import { ErrorMessage } from './simple.tsx';

const TITLES: Record<ListKind, string> = {
  workplace: 'Workplace list',
  name: 'Names list',
};
const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** The spelling lists, under the Settings page's heading for them. */
export function Lists() {
  return (
    <Box>
      <Typography sx={{ mb: 2 }}>
        The names and workplaces you expect, so Tally reads them better and suggests spellings. They
        never add a worker or a workplace to the Excel. Write one entry per line. Give an entry's
        other spellings after an equals sign: the Hebrew spelling, then =, then the English (
        <code dir="ltr">עינב = Einav</code>). Or paste two columns from Excel. A workplace with
        several names, even very different ones, goes on one line with = between each name (
        <code dir="ltr">משק ברזלי = Golan Farm = Hadar Packing</code>). The first Hebrew name on a
        line is the workplace&apos;s name in the Excel and in Tally, whatever a ticket says. Lines
        starting with # are skipped. Up to {MAX_LIST_ENTRIES} entries of {MAX_LIST_LINE} characters.
      </Typography>
      {LIST_KINDS.map((kind) => (
        <SpellingList key={kind} kind={kind} />
      ))}
    </Box>
  );
}

function SpellingList({ kind }: { kind: ListKind }) {
  const client = useQueryClient();
  const list = useQuery<ListEntry[], ApiError>({
    queryKey: ['lists', kind],
    queryFn: () => api(`/api/lists/${kind}`),
  });
  if (list.error)
    return <ErrorMessage message={list.error.message} retry={() => void list.refetch()} />;
  if (!list.data) return <Typography>Loading the {TITLES[kind].toLowerCase()}…</Typography>;
  return (
    <ListEditor
      kind={kind}
      title={TITLES[kind]}
      saved={list.data}
      keeps="Tickets already read are not read again."
      save={async (text) =>
        client.setQueryData(
          ['lists', kind],
          await api<ListEntry[]>(`/api/lists/${kind}`, 'PUT', { text }),
        )
      }
    />
  );
}

/** A list as text, previewed as the server will read it, replaced after "Are you sure?". */
export function ListEditor(props: {
  kind: ListKind | 'box';
  title: string;
  saved: ListEntry[];
  /** What replacing it leaves alone, said in the "Are you sure?" window. */
  keeps: string;
  intro?: ReactNode;
  save: (text: string) => Promise<unknown>;
}) {
  const { kind, title, saved } = props;
  /** What the person typed; null while the box shows the saved list. */
  const [draft, setDraft] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const save = useMutation<unknown, ApiError, string>({
    mutationFn: props.save,
    onSuccess: () => setDraft(null),
    onSettled: () => setAsking(false),
  });

  const text = draft ?? saved.map((e) => [e.name, ...e.spellings].join(' = ')).join('\n');
  // The server reads the text with the same parseList, so this preview is what it will save.
  const parsed = draft === null ? null : parseList(kind, draft);
  let change = '';
  let removed = 0;
  if (parsed?.ok) {
    const before = new Set(saved.map((e) => e.name));
    const after = new Map(parsed.entries.map((e) => [e.name, e.spellings]));
    const added = [...after.keys()].filter((n) => !before.has(n)).length;
    removed = [...before].filter((n) => !after.has(n)).length;
    // Other spellings dropped from entries that stay: reading no longer knows them either.
    const dropped = saved.reduce((n, e) => {
      const kept = after.get(e.name);
      return n + (kept ? e.spellings.filter((x) => !kept.includes(x)).length : 0);
    }, 0);
    change =
      after.size === 0
        ? `The list will be empty (was ${saved.length}).`
        : `${entries(after.size)} (was ${saved.length}): ${added} new, ${removed} no longer on the list` +
          (dropped > 0 ? `, ${dropped} other spelling${dropped === 1 ? '' : 's'} removed.` : '.');
  }

  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="h6" component="h3">
        {title}
      </Typography>
      {props.intro}
      <Typography>{entries(saved.length)}.</Typography>
      <TextField
        label={title}
        value={text}
        onChange={(e) => setDraft(e.target.value)}
        multiline
        minRows={3}
        maxRows={12}
        fullWidth
        sx={{ my: 1 }}
        // Each line takes its own direction: Hebrew lines read right to left.
        slotProps={{ htmlInput: { dir: 'auto', style: { unicodeBidi: 'plaintext' } } }}
      />
      {parsed && !parsed.ok && <Alert severity="error">{parsed.problem}</Alert>}
      {change && <Typography>{change}</Typography>}
      {save.error && <Alert severity="error">{save.error.message}</Alert>}
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button
          variant="contained"
          disabled={!parsed?.ok || save.isPending}
          onClick={() => setAsking(true)}
        >
          Replace the list
        </Button>
        {draft !== null && <Button onClick={() => setDraft(null)}>Discard changes</Button>}
      </Stack>
      <ConfirmDialog
        open={asking}
        title={`Replace the ${title.toLowerCase()}?`}
        text={
          `${change} ${props.keeps}` +
          (kind === 'name' && removed > 0
            ? ' Names added from confirmed tickets that are not in your text will be removed.'
            : '')
        }
        confirm="Replace"
        busy={save.isPending}
        onConfirm={() => save.mutate(draft!)}
        onClose={() => setAsking(false)}
      />
    </Box>
  );
}
