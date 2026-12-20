// The ticket boxes on the check screen (D79): one checkbox per box the agency named, at most one
// ticked. A box's list ticks it until a person saves the ticket, or when its name or place is
// changed; the person's click wins over both (D66).
import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';
import type { TicketBox } from '../api.ts';

/** What the boxes show: the box ticked, and the note about the lists, if any. */
export function boxPick(opts: {
  /** The boxes whose lists have this worker at this place. */
  matched: TicketBox[];
  saved: { boxId: string | null; boxSaved: boolean };
  /** The name or the place was changed in the form. */
  moved: boolean;
  /** The person's own click; undefined until they click. */
  choice: string | null | undefined;
}) {
  const { matched, saved, moved, choice } = opts;
  const listDecides = moved || !saved.boxSaved;
  const auto = listDecides ? (matched.length === 1 ? matched[0]!.id : null) : saved.boxId;
  const notice =
    choice === undefined && listDecides && matched.length > 0
      ? matched.length === 1
        ? `On the ${matched[0]!.name} list: untick it if this is someone else.`
        : `On the ${matched
            .map((b) => b.name)
            .join(' and ')} lists: tick the right one, if any (only one can be ticked).`
      : null;
  return { boxId: choice === undefined ? auto : choice, notice };
}

export function BoxChoice(props: {
  boxes: TicketBox[];
  boxId: string | null;
  notice: string | null;
  onChange: (boxId: string | null) => void;
  /** Keeps the ids apart when two forms are on one page. */
  idPrefix: string;
}) {
  if (props.boxes.length === 0) return null;
  const note = `${props.idPrefix}-box-note`;
  return (
    <Box>
      {props.boxes.map((b) => (
        <FormControlLabel
          key={b.id}
          label={b.name}
          control={
            <Checkbox
              id={`${props.idPrefix}-box-${b.id}`}
              checked={props.boxId === b.id}
              onChange={(e) => props.onChange(e.target.checked ? b.id : null)}
              slotProps={{ input: { 'aria-describedby': props.notice ? note : undefined } }}
            />
          }
        />
      ))}
      {props.notice && (
        <Typography id={note} variant="body2" color="text.secondary">
          {props.notice}
        </Typography>
      )}
    </Box>
  );
}
