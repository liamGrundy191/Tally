// Small pages and messages.
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Typography,
} from '@mui/material';
import { AGENCY_TIME_ZONE } from '@tally/shared';
import { type ReactNode, useEffect, useRef } from 'react';
import { Link } from 'react-router';

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A moment as its date in Israel (DD/MM/YY): when a month was closed, when an invite ends. */
export const dateInIsrael = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: AGENCY_TIME_ZONE,
  });

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="h4" component="h1" gutterBottom>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

export function NotFound() {
  return (
    <Page title="That page does not exist.">
      <Button component={Link} to="/months">
        Back to the months
      </Button>
    </Page>
  );
}

export function ErrorMessage({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <Box sx={{ m: 4, maxWidth: 720 }}>
      <Alert
        severity="error"
        action={
          retry && (
            <Button color="inherit" onClick={retry}>
              Try again
            </Button>
          )
        }
      >
        {message}
      </Alert>
    </Box>
  );
}

/** Shown instead of a page that crashed: a plain message, never the technical details. */
export function RouteError() {
  return (
    <Box sx={{ m: 4, maxWidth: 720 }}>
      <Alert
        severity="error"
        action={
          <Button color="inherit" onClick={() => window.location.reload()}>
            Reload
          </Button>
        }
      >
        Something went wrong on this page. Reload it to try again.
      </Alert>
    </Box>
  );
}

/** A yes/no question; Cancel has the focus, so Enter alone never confirms it. */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  text: ReactNode;
  confirm: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  // After the dialog's own focus handling, which StrictMode runs twice and can move elsewhere.
  useEffect(() => {
    if (!props.open) return;
    const id = setTimeout(() => cancel.current?.focus());
    return () => clearTimeout(id);
  }, [props.open]);
  return (
    <Dialog open={props.open} onClose={props.onClose} aria-labelledby="confirm-title">
      <DialogTitle id="confirm-title">{props.title}</DialogTitle>
      <DialogContent>
        <DialogContentText>{props.text}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button ref={cancel} autoFocus onClick={props.onClose}>
          Cancel
        </Button>
        <Button color="error" onClick={props.onConfirm} disabled={props.busy}>
          {props.confirm}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
