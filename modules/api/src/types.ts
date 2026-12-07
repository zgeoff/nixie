import type { BackupSchedule, ForgetBackup } from '@heynixie/backup';
import type { ConnectionsPort } from '@heynixie/connections/runtime';
import type { ComputerTakeover, WatchConnection, WatchSocket } from '@heynixie/connectors/computer';
import type {
  AudioMediaType,
  DefinitionNotice,
  FeatureID,
  ImageMediaType,
  VaultWriteRequest,
  approvalChainKinds,
} from '@heynixie/contract';
import type { CheckedTables } from '@heynixie/db/migration';
import type { DefinitionsContext, VaultGroupShortIDReader } from '@heynixie/definitions';
import type { ErasureHandle } from '@heynixie/log/erasure';
import type { RecordKind, WriteGuard } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type {
  HostMemoryStore,
  ItemIDStore,
  MemoryProposals,
  MemoryStore,
  MomentStore,
} from '@heynixie/memory';
import type { ModelMeter } from '@heynixie/models';
import type { NotebookStore } from '@heynixie/notebook';
import type { PlaceContext } from '@heynixie/policy/place';
import type { DecisionPoint } from '@heynixie/policy/rules';
import type { PromptsInForce } from '@heynixie/prompts';
import type {
  ProposalConfig,
  ProposalContext,
  ProposalKindHandler,
  QuietHours,
} from '@heynixie/proposals';
import type { TaskProfile, TasksContext } from '@heynixie/tasks/task';
import type { ReadZone } from '@heynixie/triggers/source';
import type { TurnInputs } from '@heynixie/turn-inputs';
import type { ResponseHeadersPluginContext } from '@orpc/server/plugins';
import type { Kysely, Transaction } from 'kysely';
import type { WatchTickets } from './computer/create-watch-tickets';
import type { ImageErasureRequest } from './image/erasure/build-image-erasable';
import type { ClientRegistry } from './live/create-client-registry';
import type { PasskeyState } from './passkey/passkey-state';
import type { RecordErasureRequest } from './record/erasure/build-record-erasable';
import type { FeatureProcedures } from './session/feature-procedures';

export interface APISettings {
  readonly enrolmentCodeLifetimeMs: number;

  readonly sessionIdleMs: number;

  // how long one passkey tap covers every other passkey check of the same session
  readonly passkeyWindowMs: number;

  readonly refusalIntervalMs: number;

  readonly lastSeenIntervalMs: number;

  // SHA-256 hashes, in hex, of the tokens that may make only the reads of a read-only caller
  readonly readOnlyTokenHashes: readonly string[];

  readonly isBackupEnabled: boolean;

  readonly taskDirectory: readonly TaskProfile[];

  readonly approvals?: {
    readonly defaultMinutes: number;
    readonly eveningAt: string;
    readonly morningAt: string;
    readonly quietHours: QuietHours | null;
    readonly defaultZone: string;

    // the days a proposal of each family waits before it lapses
    readonly lapseDays: ProposalConfig['lapseDays'];
  };

  // the web push settings; absent while nixie sends no web push
  readonly push?: {
    // the VAPID public key that a browser subscribes with
    readonly publicKey: string;
  };

  // the policy settings of proposed rules and mandates
  readonly policy?: {
    readonly proposedRules: {
      readonly approvals: number;
      readonly windowDays: number;
      readonly quietDays: number;
    };
    readonly mandates: { readonly maxHours: number };
  };
}

// A step of an approval chain that a feature adds. `id` is the short ID that the step is known by.
export interface ApprovalChainSession {
  readonly kind: (typeof approvalChainKinds)[number];
  readonly id: string;
}

export interface OwnerAudio {
  readonly mediaType: AudioMediaType;
  readonly durationSeconds: number;
  readonly bytes: Uint8Array<ArrayBuffer>;

  // the file's name, which the message marker shows
  readonly name: string;
}

export interface OwnerImage {
  readonly mediaType: ImageMediaType;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

interface ForgottenRecord {
  readonly recordSequence: number;
}

// The session cleanup that a test gives the runner for each forgotten record.
export type CleanupRecordSessions = (cause: ForgottenRecord) => Promise<void>;

// What the API needs to let a browser watch the computer's desktop.
export interface ComputerWatchPort {
  readonly tickets: WatchTickets;
  readonly logger: Logger;

  // Opens a watch for a socket. Null before the computer starts, and where the server holds none.
  readonly readWatch: () => ((socket: WatchSocket, deviceID: string) => WatchConnection) | null;

  // The hold on the desktop that a device session takes and gives back. Null before the computer
  // starts, and where the server holds none.
  readonly readTakeover: () => Pick<ComputerTakeover, 'start' | 'end'> | null;

  // true while a browser or screen act of the assistant runs, or ran a moment ago. A request that a
  // page sends then may come from the act, so the places page refuses changes.
  readonly readIsActing: () => boolean;
}

// A forget open past the stuck threshold, as the owner and the model read it
export interface StuckForget {
  readonly kind: string;
  readonly shortID: string | null;
  readonly openForMs: number;
}

export interface ErasureStuckPort {
  readonly readStuck: () => Promise<readonly StuckForget[]>;

  // runs each stuck forget again, and returns the ones still open afterwards
  readonly retryStuck: () => Promise<readonly StuckForget[]>;
}

// The runner's handles for the two kinds that the API begins: a record, and an image that its
// records hold.
export interface RecordForgets {
  readonly record: ErasureHandle<RecordErasureRequest>;
  readonly image: ErasureHandle<ImageErasureRequest>;
}

interface StoredFileRow {
  // the record that holds the file, and the file's place in it
  readonly sequence: number;
  readonly position: number;
  readonly mediaType: string;
}

export type StoredFileEntry =
  | { readonly kind: 'missing' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'ok'; readonly row: StoredFileRow; readonly name: string };

interface StoredFileListOptions {
  // the cursor of an earlier page, as its nextCursor gave it
  readonly cursor?: string | undefined;
  readonly kind?: 'image' | 'other' | undefined;
  readonly limit: number;
}

interface ListedStoredFile {
  readonly file: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
  readonly recordedAt: Date;
  readonly thread: string;
  readonly sequence: number;
  readonly position: number;
  readonly isSent: boolean;
  readonly runFileCount: number;
}

// The files that tool calls stored, which the files procedures serve.
interface StoredFilesPort {
  readonly readEntry: (fileID: string) => Promise<StoredFileEntry>;

  // undefined when a forget made the file's record unreadable
  readonly readBytes: (
    row: Pick<StoredFileRow, 'sequence' | 'position'>,
  ) => Promise<Uint8Array<ArrayBuffer> | undefined>;

  readonly list: (options: StoredFileListOptions) => Promise<{
    readonly files: readonly ListedStoredFile[];
    readonly nextCursor: string | null;
  }>;
}

export interface APIContext extends TasksContext {
  readonly settings: APISettings;

  // Absent, the server holds no stored files, so no file ID names one and the list is empty.
  readonly files?: StoredFilesPort;

  // the features that are on in this deployment, which nixie.read reports
  readonly features: readonly FeatureID[];

  // presence and the open device streams, which a restart drops
  readonly clients: ClientRegistry;

  // the server's own log, which a page event that a limit drops writes a line to; absent, the
  // server holds none
  readonly logger?: Logger;

  // challenges, registration options and the host code, which a restart drops
  readonly passkeys: PasskeyState;

  // resolves 'owner' to the zone of the newest message, or to the configured default
  readonly readZone: ReadZone;

  // The procedures of each feature that is on, which the router mounts in place of the answers of a
  // feature that is off. The server reads it as the API starts, after the features start.
  readonly readFeatureProcedures?: () => FeatureProcedures;

  // The handlers of the kinds of proposal that the features that are on add, which join those of the
  // core kinds.
  readonly collectProposalHandlers?: (context: ProposalContext) => readonly ProposalKindHandler[];

  // The step that each given task adds to an approval chain beyond the message and the tasks, such as
  // the session that a task supervises, by task ID. Absent, no task adds one.
  readonly readChainSessions?: (
    taskIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, ApprovalChainSession>>;

  // The model gateway's control port, for the admin page's health. Absent, the server holds no
  // gateway, and the page says so.
  readonly gateway?: Pick<ModelMeter, 'readStatus' | 'readPlanLogins'>;

  // The model keys that profiles name as stored. Absent, the server holds none.
  readonly modelKeys?: ModelKeysPort;

  // absent, the server holds no computer to watch
  readonly computerWatch?: ComputerWatchPort;

  // The erasure runner's stuck forgets, which start after the API context. Null before they start,
  // and absent where the server holds none.
  readonly readErasure?: () => ErasureStuckPort | null;

  // The erasure runner's handles for a record and an image, which start after the API context. Null
  // before they start, and absent where the server holds none.
  readonly readForgets?: () => RecordForgets | null;

  // The Google connections, which start after the API context. Null before they start, and absent
  // where the server holds none.
  readonly readConnections?: () => ConnectionsPort | null;

  // Binds a passkey tap to a change in the vault: the keyed digest of the request. Null before the
  // vault starts, and absent where it is off.
  readonly readVaultBinder?: () => VaultBinder | null;

  // What a challenge on a locked vault entry or on the vault's lock key pair returns. Null before
  // the vault starts, and absent where it is off.
  readonly readVaultLock?: () => VaultLockReader | null;

  // The credential of each passkey that holds a copy of the vault's lock private key. It answers
  // while the vault is off too, because the copies stay stored. Absent, no passkey holds one.
  readonly readLockCopyHolders?: (db: Kysely<unknown>) => Promise<ReadonlySet<string>>;

  // The checks that keep a passkey live, which features fill. Empty or absent, nothing holds one.
  readonly readRevokeGuards?: () => readonly RevokeGuard[];

  // The short ID of each vault group that a mandate's rule names, by name. Absent where the vault is
  // off, so every name is unknown.
  readonly readVaultGroupShortIDs?: VaultGroupShortIDReader;

  // The notebook, which starts after the API context. Null before it starts, and absent where the
  // server holds none.
  readonly readNotebook?: () => ViewNotebookStore | null;

  // the notice of each named change, by change ID, in the owner's zone at read time
  // Absent, no record carries a notice.
  readonly readDefinitionNotices?: (
    db: Kysely<unknown>,
    changeIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, DefinitionNotice>>;
}

// The lock key pair as one challenge returns it. Each value is ciphertext, a salt or a public key.
export interface LockChallenge {
  // the vault salt, as base64url
  readonly prfSalt: string;

  // the lock public key, or null while the vault has none
  readonly publicKey: string | null;

  // the lock copy of each live passkey that holds one
  readonly copies: readonly { readonly credentialID: string; readonly wrapped: string }[];

  // the lock private key wrapped under the recovery code, or null while the vault has none
  readonly recoveryCopy: string | null;

  // The digest of the public key and the key store ID of the recovery copy, which the challenge
  // binds, so a call that answers it stores nothing for a lock key pair that has since changed.
  readonly lockKey: string | null;
  readonly recoveryKeyID: string | null;
}

// What a challenge that opens a vault entry returns, by the entry's account
export interface EntryChallenge {
  // the PRF input of the check: the vault salt for an entry sealed to the lock public key, or the
  // entry's own salt for any other entry
  readonly prfSalt: string;

  // What the web client opens the entry key with, for an entry sealed to the lock public key: the
  // lock public key, the lock copy of each live passkey that holds one, and the sealed entry key.
  // Null for any other entry. Each value is ciphertext or a public key.
  readonly lock: {
    readonly publicKey: string;
    readonly copies: LockChallenge['copies'];
    readonly entryKey: string;
  } | null;
}

export interface VaultLockReader {
  // what a challenge of a call that opens a vault entry returns, by account
  readonly readEntryChallenge: (account: string) => Promise<EntryChallenge>;

  // makes the vault salt when the vault has none, and writes nothing otherwise
  readonly writeVaultSalt: () => Promise<void>;

  // The lock key pair for a check on it, as one state of the vault. Write the vault salt first.
  readonly readLockChallenge: () => Promise<LockChallenge>;

  // marks a new key store ID before an answer's transaction, because a mark commits before its key
  readonly writeKeyReservation: () => Promise<string>;

  // moves the entry that the answer's tap opened for the action, under the reserved key store ID
  readonly writeMove: (tx: Transaction<unknown>, actionID: string, keyID: string) => Promise<void>;

  // destroys the keys that a committed move replaced, or removes a reserved key that no move took
  readonly settleKeyReservation: (keyID: string) => Promise<void>;
}

// A feature's claim on a passkey. A revoke asks each guard inside its transaction, and refuses while
// one says the passkey is needed. A revoke that goes ahead lets each guard release what it holds for
// the passkey, and runs what each returns once the transaction commits.
export interface RevokeGuard {
  readonly probeNeeded: (tx: Transaction<unknown>, credentialID: string) => Promise<boolean>;
  readonly release: (
    tx: Transaction<unknown>,
    credentialID: string,
  ) => Promise<() => Promise<void>>;
}

// The keyed digest of a vault request, in which each secret field is replaced by a keyed hash.
export type VaultBinder = (request: VaultWriteRequest) => Promise<string>;

// A key that the admin page stores for the model profiles that name it as `stored:<name>`.
export interface ModelKeySlot {
  readonly name: string;
  readonly profiles: readonly string[];

  // null while no key is stored
  readonly fingerprint: string | null;
  readonly updatedAtMs: number | null;
}

// The API's way into the keys that model profiles name as stored. It holds no way to read a value.
export interface ModelKeysPort {
  readonly readSlots: () => Promise<readonly ModelKeySlot[]>;

  // Stores the key under the name. The guard runs in the write transaction of the change, and a
  // refusal stores nothing.
  readonly write: (name: string, value: string, guard?: WriteGuard) => Promise<ModelKeyWrite>;
}

export type ModelKeyWrite =
  | { readonly kind: 'stored'; readonly fingerprint: string }
  | { readonly kind: 'unknown_name' }
  | { readonly kind: 'refused' };

export type HostTurnInputs = Pick<TurnInputs, 'list' | 'open' | 'set'>;

export interface HostRouterOptions {
  readonly context: APIContext;

  // the turn-input log; with none, its procedures answer NOT_CONFIGURED
  readonly turnInputs?: HostTurnInputs;

  readonly readMemory: ReadHostMemory;

  readonly readBackups: ReadHostBackups;

  // decides the host's own calls, such as the log export, under the rules in force
  readonly decide: DecisionPoint;

  readonly runReset: () => Promise<HostReset>;
  readonly runConversationReset: () => Promise<HostConversationReset>;

  readonly runInForceSeed: () => Promise<void>;

  // the directory's write context; null before the server parts start
  readonly readPlaces: () => PlaceContext | null;

  // the context of a runtime change of a task definition; null before the server holds its parts
  readonly readDefinitions: () => DefinitionsContext | null;

  readonly readInForce: () => PromptsInForce | null;
  readonly wakeExports: () => void;

  readonly gate: HostCallGate;
}

interface HostCallGate {
  readonly runCall: <T>(call: () => Promise<T>, onClosed: () => Promise<T>) => Promise<T>;
}

export type ReadHostMemory = () => HostMemoryStore | null;

export type HostBackups =
  | { readonly state: 'off' }
  | { readonly state: 'on'; readonly schedule: Pick<BackupSchedule, 'stage'> };

// null until the backups part has started
export type ReadHostBackups = () => HostBackups | null;

export type ViewMemoryStore = Pick<
  MemoryStore,
  | 'view'
  | 'retire'
  | 'restore'
  | 'undo'
  | 'keep'
  | 'pin'
  | 'forget'
  | 'forgetRetired'
  | 'finishForgets'
> & {
  readonly proposals: Pick<MemoryProposals, 'approve' | 'reject' | 'lapseProposal'>;
  readonly moments: Pick<
    MomentStore,
    | 'keep'
    | 'edit'
    | 'link'
    | 'readMatches'
    | 'readView'
    | 'readDestroyPreview'
    | 'beginDestroy'
    | 'finishDestroy'
    | 'readDestroyedSequence'
  >;
} & Pick<ItemIDStore, 'readItemIDMap'>;

export type ReadViewMemory = () => ViewMemoryStore | null;

// What the web client's notebook calls reach.
export type ViewNotebookStore = Pick<
  NotebookStore,
  | 'listNotes'
  | 'readClientNote'
  | 'readClientCheck'
  | 'readPrivateBodies'
  | 'writeOpened'
  | 'readForgetPreview'
  | 'beginForget'
  | 'finishForget'
  | 'readForgottenSequence'
  | 'readLinkingNotes'
>;

interface HostReset {
  readonly resetAt: Date;
  readonly lastSequence: number;
  readonly keptSessions: number;
}

export type ForgetBackupState =
  | ForgetBackup
  | { readonly state: 'off' }
  | { readonly state: 'unknown' };

export type ForgetProgress =
  | { readonly stage: 'deleting' }
  | { readonly stage: 'forgotten'; readonly sequence: number | null };

interface HostConversationReset {
  readonly resetAt: Date;
  readonly lastSequence: number;
  readonly removedKeys: number;
  readonly shreddedRecords: number;
  readonly backup: ForgetBackupState;
}

export interface APIRequestContext extends ResponseHeadersPluginContext {
  readonly sessionToken: string | undefined;
  readonly tokenSource: 'bearer' | 'cookie' | 'none';

  // the Origin header of the call
  readonly origin?: string | undefined;
}

export type SessionScope = 'full' | 'device';

export interface Identity {
  readonly identityID: string;
  readonly channel: string;
  readonly scope: SessionScope;
  readonly label: string;
  readonly pairedAt: number;
  readonly lastSeenAt: number;
}

interface IdentityRow {
  readonly identity_id: string;
  readonly channel: string;
  readonly external_id: string;
  readonly label: string;
  readonly token_hash: string | null;
  readonly paired_at: number;
  readonly last_seen_at: number;
  readonly revoked_at: number | null;
  readonly paired_sequence: number;
  readonly scope: SessionScope;
}

interface EnrolmentCodeRow {
  readonly code_hash: string;
  readonly issued_at: number;
  readonly expires_at: number;
  readonly issued_by: string | null;
  readonly used_at: number | null;
  readonly identity_id: string | null;
  readonly scope: SessionScope;
}

interface ClientActionRow {
  readonly client_action_id: string;
  readonly procedure: string;
  readonly identity_id: string | null;
  readonly input_hash: string | null;
  readonly result: string;
  readonly recorded_at: number;
}

interface RefusalRow {
  readonly refusal_key: string;
  readonly refused_at: number;
  readonly refused_sequence: number;
}

interface TaskRow {
  readonly task_id: string;
  readonly state: string;
}

interface RecordRow {
  readonly sequence: number;
  readonly thread: string | null;
  readonly kind: RecordKind;
  readonly parent: number | null;
  readonly recorded_at: number;
  readonly payload: string;
  readonly key_id: string | null;
}

interface PasskeyRow {
  readonly passkey_id: string;
  readonly credential_id: string;
  readonly public_key: Uint8Array<ArrayBuffer>;
  readonly user_handle: Uint8Array<ArrayBuffer>;
  readonly rp_id: string;
  readonly origin: string;
  readonly sign_count: number;
  readonly backup_eligible: number;
  readonly backed_up: number;
  readonly transports: string;
  readonly aaguid: string;
  readonly label: string;
  readonly registered_by: string;
  readonly authorized_by: string;
  readonly registered_at: number;
  readonly last_used_at: number | null;
  readonly revoked_at: number | null;
}

interface ThreadRow {
  readonly thread: string;
}

// mapped types, because Kysely's table map needs the index signature an interface lacks
export type APITables = CheckedTables<
  Readonly<{
    identities: IdentityRow;
    enrolment_codes: EnrolmentCodeRow;
    client_actions: ClientActionRow;
    refusals: RefusalRow;
    tasks: TaskRow;
    records: RecordRow;
    threads: ThreadRow;
    passkeys: PasskeyRow;
  }>,
  'tasks' | 'records' | 'threads' | 'passkeys'
>;
