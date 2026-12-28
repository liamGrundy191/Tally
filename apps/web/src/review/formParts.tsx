// What the two check forms share: the Tally ticket's (TicketForm) and another ticket's
// (FreeFormForm).
import {
  Autocomplete,
  Button,
  Menu,
  MenuItem,
  type SxProps,
  TextField,
  type Theme,
} from '@mui/material';
import { ACCEPTABLE_FLAGS } from '@tally/shared';
import { type ReactNode, useState } from 'react';

/** A warning the person can answer with "the paper really says this". */
export const isAcceptable = (f: { code: string }) =>
  (ACCEPTABLE_FLAGS as readonly string[]).includes(f.code);

export const NAME_LABEL = 'Name in English (for the Excel)';

/** The name for the Excel: picked from the names offered, or typed. */
export function NameBox(props: {
  id: string;
  /** Names to pick from, in the order offered (5.2). */
  names: { name: string; group: string }[];
  value: string;
  onChange: (name: string) => void;
  onFocus?: () => void;
  error?: boolean;
  helperText?: ReactNode;
  sx?: SxProps<Theme>;
}) {
  return (
    <Autocomplete
      id={props.id}
      freeSolo
      options={props.names}
      groupBy={(o) => o.group}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)}
      // The typed text is the value, so Enter with nothing picked keeps what was typed.
      inputValue={props.value}
      onInputChange={(_, v) => props.onChange(v)}
      renderInput={(params) => (
        <TextField
          {...params}
          label={NAME_LABEL}
          error={props.error}
          helperText={props.helperText}
          sx={props.sx}
          onFocus={props.onFocus}
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...params.slotProps.htmlInput, dir: 'auto' },
          }}
        />
      )}
    />
  );
}

/** The rarer actions wait under "More" (T5.1). */
export function MoreMenu(props: {
  disabled: boolean;
  onSkip: () => void;
  onReprocess?: () => void;
  onRemove: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const pick = (action: () => void) => () => {
    setAnchor(null);
    action();
  };
  return (
    <>
      <Button
        onClick={(e) => setAnchor(e.currentTarget)}
        disabled={props.disabled}
        aria-haspopup="menu"
      >
        More
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <MenuItem onClick={pick(props.onSkip)}>Skip for now</MenuItem>
        {props.onReprocess && (
          <MenuItem onClick={pick(props.onReprocess)}>Read the scan again (costs money)</MenuItem>
        )}
        <MenuItem onClick={pick(props.onRemove)} sx={{ color: 'error.main' }}>
          Remove ticket
        </MenuItem>
      </Menu>
    </>
  );
}
