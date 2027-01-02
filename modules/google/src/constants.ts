import type { Impact } from '@heynixie/kernel';
import type { Sites } from '@heynixie/secrets';

export const CLIENT_SUBJECT_TYPE = 'google.client';
export const ACCOUNT_SUBJECT_TYPE = 'google.account';

export const CLIENT_KINDS = {
  set: 'google.client-set',
  removed: 'google.client-removed',
} as const;

// The first two are about a sign-in that is still open in your browser.
export const SIGN_IN_KINDS = {
  begun: 'google.sign-in-begun',
  failed: 'google.sign-in-failed',
  signedIn: 'google.signed-in',
} as const;

export const ACCOUNT_KINDS = {
  signedIn: SIGN_IN_KINDS.signedIn,
  changed: 'google.account-changed',
  checked: 'google.checked',
} as const;

export const SEEN_KIND = 'google.seen';

// Where Google takes each kind of request.
export const GOOGLE = {
  authorizeURL: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenURL: 'https://oauth2.googleapis.com/token',
  revokeURL: 'https://oauth2.googleapis.com/revoke',
  issuer: 'https://accounts.google.com',
} as const;

export const TOKEN_ORIGIN = 'https://oauth2.googleapis.com';
export const GMAIL_ORIGIN = 'https://gmail.googleapis.com';

// Calendar and Drive.
export const APIS_ORIGIN = 'https://www.googleapis.com';
export const DOCS_ORIGIN = 'https://docs.googleapis.com';
export const SHEETS_ORIGIN = 'https://sheets.googleapis.com';

// What the sign-in of an account is among the secrets.
export const SIGN_IN_TYPE = 'account';

// Where the sign-in of an account may go.
export const SIGN_IN_SITES = {
  origins: [GMAIL_ORIGIN, APIS_ORIGIN, DOCS_ORIGIN, SHEETS_ORIGIN],
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
} as const satisfies Sites;

export const PERMISSIONS = ['gmail', 'calendar', 'calendar-list', 'drive'] as const;

// The scope that each permission is, as Google names it.
export const PERMISSION_SCOPES = {
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  calendar: 'https://www.googleapis.com/auth/calendar.events',
  'calendar-list': 'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  drive: 'https://www.googleapis.com/auth/drive',
} as const;

// Why an account fails. unauthorised: Google refuses a sign-in that renews. The rest say why it doesn't
// renew.
export const FAILING_REASONS = ['denied', 'refused', 'busy', 'no-answer', 'unauthorised'] as const;
export const DAY_MS = 24 * 60 * 60_000;

// How long before the end of a sign-in it counts as about to end.
export const ENDING_MS = 3 * DAY_MS;

// How long nixie keeps the words of an item after it last showed the item.
export const KEEP_SEEN_MS = 90 * DAY_MS;

export const READS_ACCOUNTS = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
  uses: [],
  price: 0,
} as const satisfies Impact;
