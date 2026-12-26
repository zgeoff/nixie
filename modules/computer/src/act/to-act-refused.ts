import type { GuestReply, StopReason } from '@heynixie/computer-wire';
import type { ActRefusalKind } from './act-refusal.ts';
import { buildRefused } from './refuse-act.ts';
import type { ActRefused } from './types.ts';

const REFUSALS: Record<StopReason, { readonly kind: ActRefusalKind; readonly message: string }> = {
  gone: {
    kind: 'tab-closed',
    message:
      'The tab is closed: somebody closed it, the computer slept, or its browser restarted. Open the page again.',
  },
  changed: {
    kind: 'page-changed',
    message: 'The page or the control is no longer the one in the view. Read the page again.',
  },
  'posts-elsewhere': {
    kind: 'posts-elsewhere',
    message: 'The form sends what it holds to another site, so nixie stopped it.',
  },
  scan: {
    kind: 'holds-secret',
    message: 'What the page was about to send holds a secret, so nixie kept it in.',
  },
  unreachable: { kind: 'unreachable', message: 'The site did not answer.' },
  moved: {
    kind: 'screen-changed',
    message: 'Another window or page is in front now. Take a new screenshot.',
  },
  terminal: {
    kind: 'use-run',
    message: 'The terminal is in front. Run a command with computer_run instead.',
  },
  'address-bar': {
    kind: 'use-browser-open',
    message:
      'That would reach the address bar or the tabs. Open an address with computer_browser_open instead.',
  },
  'card-held': {
    kind: 'card-held',
    message:
      'A card field of the page still holds what nixie typed, so the page takes no act until that is gone.',
  },
  'too-large': { kind: 'too-large', message: 'The file is larger than 25 MiB.' },
  missing: { kind: 'missing', message: 'There is no such file.' },
  outside: {
    kind: 'outside',
    message: "The path leads outside the folder that holds the computer's files.",
  },
  'too-many-tabs': {
    kind: 'too-many-tabs',
    message: '5 tabs are open, which is the most. Close one first.',
  },
  'unknown-keys': {
    kind: 'unknown-keys',
    message: 'Nothing is named by those keys. Write them like ctrl+s, Tab or Enter.',
  },
  'no-download': { kind: 'no-download', message: 'The control started no download.' },
  'disk-full': {
    kind: 'disk-full',
    message: "The computer's disk is full, so the file was not saved whole.",
  },
  'out-of-memory': {
    kind: 'out-of-memory',
    message:
      'The computer ran out of memory and a process was stopped; a browser tab may be closed, and the files on its disk are kept.',
  },
  failed: { kind: 'failed', message: 'The computer could not do it.' },
};

const MAY_HAVE_ACTED =
  'It may have happened all the same, so look at the page before you try again.';

type Stopped = Extract<GuestReply, { kind: 'stopped' }>;

export function toActRefused(
  stopped: Pick<Stopped, 'error' | 'mayHaveActed' | 'reason'>,
): ActRefused {
  const refusal = REFUSALS[stopped.reason];

  const cause =
    stopped.error === undefined ? refusal.message : `The site did not answer: ${stopped.error}.`;

  const message = stopped.mayHaveActed ? `${cause} ${MAY_HAVE_ACTED}` : cause;

  return buildRefused(refusal.kind, message);
}
