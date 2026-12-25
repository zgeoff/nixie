import type { ActionID, SubjectID } from '@heynixie/kernel';
import type { ChangedSignIn, SecretHandle, SignInHandle } from '@heynixie/secrets';
import type { PERMISSIONS } from './constants.ts';

export interface GoogleOptions {
  // The thread that hears that an account broke, works again or was turned off.
  readonly news: { readonly threadID: string };

  // The type of the subject that one stretch of background work has in its cause, so the news can
  // count those that went without an account.
  readonly runType: string;

  // The user's configured name.
  readonly ownerName: string;

  // Where Google sends your browser back to, or null while nixie has no web address.
  readonly returnURL: string | null;

  // How long nixie keeps the words of an item after it last showed the item.
  readonly keepSeenMs: number;
}

export type GoogleClients = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

export type GoogleSignIns = Pick<SignInHandle, 'begin' | 'list' | 'remove' | 'seal'>;

export type Permission = (typeof PERMISSIONS)[number];

// left-out: you left it out on Google's page. api-off: its API is off in your Google project.
export type PermissionState = 'granted' | 'left-out' | 'api-off';

export type Permissions = Readonly<Record<Permission, PermissionState>>;

// failing: its sign-in no longer renews, and may again. ended: only a new sign-in helps.
export type AccountState = 'working' | 'failing' | 'ended';

export type FailingReason = NonNullable<ChangedSignIn['reason']>;

export type AccountID = SubjectID<'google.account'>;

// A connected account.
export interface Account {
  readonly accountID: AccountID;

  // As Google gave it.
  readonly address: string;
  readonly signInRef: string;

  // The action that last signed it in, which stands in for your answer when a worker goes to Google.
  readonly signedInBy: ActionID;

  // The seq of its latest sign-in, and of its first.
  readonly signedInSeq: number;
  readonly sinceSeq: number;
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
  action_id: string;

  // JSON: the scopes that you granted.
  scopes: string;
  ends_at_ms: number | null;
  since_seq: number;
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

// The threads of sent mail that the poll has yet to read.
interface SentTable {
  message_id: string;
  account_id: string;
  thread_digest: string;
  event_id: string;
  seq: number;
}

export interface GoogleTables {
  google_clients: ClientsTable;
  google_sign_ins: SignInsTable;
  google_accounts: AccountsTable;
  google_told_runs: ToldRunsTable;
  google_items: ItemsTable;
  google_sent: SentTable;
}

export type AccountRow = Readonly<AccountsTable>;

export type ItemRow = Readonly<ItemsTable>;

export interface GoogleScope {
  readonly name: 'google';
  readonly tables: GoogleTables;
  readonly subjects: 'google.client' | 'google.account' | ItemType;
}
