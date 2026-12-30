import type { Files } from '@heynixie/files';
import type {
  FeatureKit,
  ReadTx,
  SubjectRef,
  WiredPort,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type {
  FillReport,
  FillRequest,
  PutResult,
  PutSecret,
  PutTx,
  RemoveOptions,
  SealableHandle,
} from '@heynixie/secrets';
import type { FeatureTimers } from '@heynixie/timers';
import type { FillInputs } from './fill/build-fill-inputs.ts';
import type { LocksTables } from './lock/locks-projection.ts';

// State.

export type EntryKind = 'card' | 'password';

interface EntriesTable {
  entry_id: string;

  // Names the entry in the mark that takes the place of its password in a text.
  short_id: string | null;

  // the event that seals its label and username
  added_event_id: string;
  kind: EntryKind;
  group_id: string;
  is_assistant_owned: number;
  is_pending: number;
  is_forgotten: number;
  version: number;

  // The secret it holds, as a JSON list: the password, or the whole card. An account holds more than
  // one password from a change until a sign-in shows which one works, and a fill types the first.
  refs: string;

  // The password that a change under way types into the page, until the entry keeps one of the two.
  next_ref: string | null;

  // when an unfinished sign-up was told
  overdue_at_ms: number | null;

  // where its last change stands in the log
  seq: number;
}

interface EntrySitesTable {
  entry_id: string;
  place: number;
  site: string;
}

interface GroupsTable {
  group_id: string;
  name: string;
  is_default: number;
}

interface FailedFillsTable {
  page_id: string;
  file_id: string;
  seq: number;
}

export interface VaultTables extends LocksTables {
  readonly vault_entries: EntriesTable;
  readonly vault_entry_sites: EntrySitesTable;
  readonly vault_groups: GroupsTable;
  readonly vault_failed_fills: FailedFillsTable;
}

export type EntryRow = Readonly<EntriesTable>;

export interface VaultScope {
  readonly name: 'vault';
  readonly tables: VaultTables;
  readonly subjects: 'vault.entry' | 'vault.group' | 'vault.lock' | 'vault.page';
}

export type VaultKit = Pick<FeatureKit<VaultScope>, 'operation' | 'port' | 'readPort' | 'worker'>;

export type VaultReadTx = ReadTx<VaultScope>;

export type VaultWriteTx = WriteTx<VaultScope>;

// An entry that wasn't forgotten, with no word of it but its sites.
export interface Entry {
  readonly entryID: string;
  readonly shortID: string | null;
  readonly kind: EntryKind;
  readonly groupID: string;
  readonly isAssistantOwned: boolean;
  readonly isPending: boolean;
  readonly version: number;
  readonly refs: readonly string[];
  readonly nextRef: string | null;
  readonly sites: readonly string[];
}

export interface EntryWords {
  readonly label: string;
  readonly username: string | null;
}

export interface Group {
  readonly groupID: string;
  readonly name: string;
  readonly isDefault: boolean;
}

// The browser, as the computer gives it.

export interface PageField {
  readonly control: string;

  // such as username or new-password, or null for one that takes nothing
  readonly role: string | null;
  readonly origin: string;

  // 0 in the page, and 1 in a frame directly in it
  readonly depth: number;

  // the origin that its form sends to
  readonly postsTo: string | null;

  // the place of its form among the forms of its page or frame, or -1 in none
  readonly form: number;
  readonly skipped: string | null;
}

interface PageControl {
  readonly control: string;
  readonly depth: number;
  readonly form: number;
  readonly frameIndex?: number;
  readonly postsTo?: string | null;

  // Its middle on the picture, from 0 to 1 across and down, or null out of view.
  readonly point: { readonly x: number; readonly y: number } | null;
}

// A page as the assistant last read it.
export interface PageView {
  // names the tab for a fill
  readonly tab: string;

  // such as https://tide.example
  readonly origin: string;
  readonly host: string;
  readonly desktop: SubjectRef;
  readonly picture: SubjectRef | null;
  readonly controls: readonly PageControl[];
  readonly fields: readonly PageField[];
}

interface LandingAsked {
  readonly paymentOrigins: readonly string[];
  readonly signal: AbortSignal;
}

interface Landing {
  readonly address: string;
  readonly hasMoved: boolean;
  readonly hasPasswordField: boolean;
}

export interface VaultBrowser<View extends PageView> {
  // The subject type of a view, whose short IDs the assistant gives.
  readonly viewType: string;
  readonly readView: WiredReadPort<[viewID: string], View | null>;

  // Secrets checks the page before it opens a value, and the browser types it.
  readonly fillPage: (request: FillRequest, view: View) => Promise<FillReport>;
  readonly readLanding: (view: View, asked: LandingAsked) => Promise<Landing>;
  readonly readPageCopy: (view: View, signal: AbortSignal) => Promise<Uint8Array>;
  readonly clearSite: WiredPort<[origins: readonly string[]], void>;
}

// The vault's own secrets, whose locks the vault looks after.
export interface EntrySecrets extends Pick<SealableHandle, 'list' | 'listSealed' | 'seal'> {
  // With lockWith, the new secret goes under the lock of the one it names, while that one is locked.
  readonly put: (tx: PutTx, secret: PutSecret, lockWith?: string) => Promise<PutResult>;
  readonly lock: (tx: PutTx, refs: readonly string[]) => Promise<{ readonly lockID: string }>;

  // Opens everything under the lock of the one it names.
  readonly unlock: (tx: PutTx, ref: string) => Promise<void>;
  readonly remove: (
    tx: Pick<PutTx, 'wired'>,
    ref: string,
    options?: RemoveOptions,
  ) => Promise<boolean>;
}

// What the operations work with.
export interface VaultPlan {
  readonly secrets: EntrySecrets;
  readonly timers: Pick<FeatureTimers, 'at' | 'cancel'>;
  readonly files: Pick<Files, 'save' | 'stage'>;

  // Whether a move from one group to another lets nixie do more without asking.
  readonly isWider: WiredReadPort<[from: SubjectRef, to: SubjectRef], boolean>;

  // Whether locks are set up, with a passkey that opens them.
  readonly readCanLock: (tx: VaultReadTx) => Promise<boolean>;
  readonly takesCards: boolean;
  readonly ownerName: string;
  readonly pendingNoticeAfterMs: number;
}

// The fills of the assistant.

export interface FillPlan<View extends PageView> extends VaultPlan {
  readonly browser: VaultBrowser<View>;
  readonly inputs: FillInputs;

  // Whether the mail of an account with that username reaches the assistant.
  readonly readGetsMail: WiredReadPort<[username: string | null], boolean>;
}

export type FillPurpose = 'change-password' | 'sign-in' | 'sign-up';

// The controls that each value goes into.
export interface FillControls {
  readonly username: readonly string[];
  readonly password: readonly string[];
  readonly newPassword: readonly string[];
}

export interface FillIntent {
  readonly purpose: FillPurpose;
  readonly viewID: string;
  readonly submit: string;
  readonly entryID: string;

  // The entry as it was approved. Another version is typed nowhere.
  readonly version: number;
  readonly desktop: SubjectRef;
}

// What became of a field of the page.
export interface FilledField {
  readonly control: string;
  readonly role: string | null;
  readonly isFilled: boolean;

  // why it takes nothing
  readonly skipped: string | null;
}

// What a payment needs of a card, with no part of it.
export interface Card {
  readonly entry: SubjectRef;
  readonly group: SubjectRef;
  readonly label: string;
  readonly version: number;
  readonly isLocked: boolean;

  // names the one secret that holds the whole card, and opens nothing
  readonly refs: readonly string[];
}

// The unfinished sign-ups that were told, in the shape that notifications read.
export interface WaitingEntries {
  readonly items: readonly {
    readonly subject: SubjectRef;
    readonly sinceMs: number;
    readonly level: 'silent';

    // What a notice says of it.
    readonly text: string;
  }[];
  readonly nextAtMs: number | null;
}
