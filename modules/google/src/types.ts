import type {
  ActionID,
  ActionOrigin,
  Clock,
  SubjectID,
  SubjectRef,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { PageReader } from '@heynixie/page-text';
import type { SecretHandle, SignInHandle } from '@heynixie/secrets';
import type { FAILING_REASONS, PERMISSIONS } from './constants.ts';

export interface GoogleOptions {
  // The thread that hears that an account broke, works again or was turned off.
  readonly news: { readonly threadID: string };

  // The type of the subject that one stretch of background work has in its cause, so the news can
  // count those that went without an account.
  readonly runType: string;

  // The user's configured name.
  readonly ownerName: string;

  // The host's own clock, which a read waits on before it goes out again.
  readonly clock: Clock;

  // The user's time zone, which a card shows each time in.
  readonly readZone: WiredReadPort<[], string>;

  // The ID that the assistant reads for an account, which the page and the health of nixie show too.
  readonly readShortID: WiredReadPort<[subject: SubjectRef], string | null>;

  // Where Google sends your browser back to, or null while nixie has no web address.
  readonly returnURL: string | null;

  // Puts a link ID in place of each link of a mail's text, and gives null when the action comes from
  // no conversation. Null itself while nixie has no web feature, and each address then shows beside
  // the words of its link.
  readonly tagLinks: WiredPort<
    [action: Pick<ActionOrigin, 'cause'>, read: LinkedText],
    string | null
  > | null;

  // Reads a mail that has HTML alone, or null while nixie has no sandbox to read one in.
  readonly reader: PageReader | null;

  // How often nixie looks for new mail.
  readonly gmailPollIntervalMs: number;

  // How long an account is broken before the news says so again.
  readonly breakNoticeMs: number;

  // How long an answer to a mail wakes whoever sent the mail, when they name no time.
  readonly replyExpiryMs: number;

  // The answers to one mail wake whoever sent it at most once in this time.
  readonly wakeWindowMs: number;
}

// A text with a mark where each link stands, and the target of each by its index.
export interface LinkedText {
  readonly text: string;
  readonly links: readonly string[];
}

export type GoogleClients = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

export type GoogleSignIns = Pick<SignInHandle, 'begin' | 'list' | 'remove' | 'seal'>;

export type Permission = (typeof PERMISSIONS)[number];

// left-out: you left it out on Google's page. api-off: its API is off in your Google project.
export type PermissionState = 'granted' | 'left-out' | 'api-off';

export type Permissions = Readonly<Record<Permission, PermissionState>>;

// failing: its sign-in doesn't work, and may again. ended: only a new sign-in helps.
export type AccountState = 'working' | 'failing' | 'ended';

export type FailingReason = (typeof FAILING_REASONS)[number];

export type AccountID = SubjectID<'google.account'>;

// A connected account.
export interface Account {
  readonly accountID: AccountID;

  // In its one form.
  readonly address: string;
  readonly signInRef: string;

  // The action that last signed it in, which stands in for your answer when a worker goes to Google.
  // Null for one that came from an earlier nixie, until you sign in to it again.
  readonly signedInBy: ActionID | null;

  // The seq of its latest sign-in, and of its first.
  readonly signedInSeq: number;
  readonly sinceSeq: number;

  // When you first signed it in.
  readonly connectedAtMs: number;
  readonly isOn: boolean;
  readonly state: AccountState;
  readonly why: FailingReason | null;
  readonly brokenSinceMs: number | null;
  readonly failedCalls: number;
  readonly lastWorkedAtMs: number | null;
  readonly endsAtMs: number | null;

  // As Google names them: what you granted at the latest sign-in.
  readonly scopes: readonly string[];
  readonly permissions: Permissions;
  readonly checkedAtMs: number | null;
}

export interface GoogleClient {
  readonly subjectID: string;
  readonly clientID: string;
  readonly secretRef: string;
}

// State. Each address, ID of Google's and word stays sealed in its event, so the tables name nobody.

interface ClientsTable {
  subject_id: string;
  event_id: string;
  secret_ref: string;
}

// The sign-ins that you may still finish in your browser.
interface SignInsTable {
  sign_in: string;
  action_id: string;
  expires_at_ms: number;
}

interface AccountsTable {
  account_id: string;

  // The event that holds the address, or null once you forgot the account.
  event_id: string | null;
  sign_in_ref: string;
  identity_digest: string;
  action_id: string | null;

  // JSON: the scopes that you granted.
  scopes: string;
  ends_at_ms: number | null;
  since_seq: number;
  connected_at_ms: number;
  signed_in_seq: number;
  is_off: 0 | 1;
  state: AccountState;
  why: FailingReason | null;
  broken_since_ms: number | null;

  // The calls that failed since it broke.
  failed_calls: number;
  last_worked_at_ms: number | null;

  // JSON: what the last check since the sign-in found of each permission, or null before one.
  checked: string | null;
  checked_at_ms: number | null;
}

// The stretches of background work that heard about an account.
interface ToldRunsTable {
  run_id: string;
  account_id: string;
  is_broken: 0 | 1;
  at_ms: number;
}

export type ItemType =
  | 'google.message'
  | 'google.thread'
  | 'google.draft'
  | 'google.event'
  | 'google.file';

interface ItemsTable {
  item_id: string;
  type: ItemType;
  account_id: string;

  // A digest of the account, the type and Google's ID.
  digest: string;
  version: string;
  seq: number;

  // The event that holds what a card needs, or null once its words are gone.
  event_id: string | null;
  shown_at_ms: number;
}

// Each mail that nixie sends, for the answers to it.
interface SentTable {
  message_id: string;
  account_id: string;

  // A digest of the account and Google's thread, or null until the mail went.
  thread_digest: string | null;

  // The event that holds Google's IDs, or null until the mail went, and once you forgot it.
  event_id: string | null;
  seq: number;

  // Whether the poll has read the thread since the mail went.
  is_read: 0 | 1;
}

// How far the poll has read in the history of each mailbox.
interface PlacesTable {
  account_id: string;
  place: string;
  polled_at_ms: number;
}

export interface GoogleTables {
  google_clients: ClientsTable;
  google_sign_ins: SignInsTable;
  google_accounts: AccountsTable;
  google_told_runs: ToldRunsTable;
  google_items: ItemsTable;
  google_sent: SentTable;
  google_places: PlacesTable;
}

export type AccountRow = Readonly<AccountsTable>;

export type ItemRow = Readonly<ItemsTable>;

export interface GoogleScope {
  readonly name: 'google';
  readonly tables: GoogleTables;
  readonly subjects: 'google.client' | 'google.account' | ItemType;
}
