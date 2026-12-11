import type { CredentialRecorder } from '@heynixie/credentials';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import type { ConnectionUnavailable } from '@heynixie/tools/definition';
import type { Generated, Selectable } from 'kysely';

interface OAuthClientRow {
  readonly oauth_client_id: string;
  readonly connector_id: Generated<string>;
  readonly provider_client_id: string;
  readonly key_id: string;
  readonly secret_sealed: Uint8Array<ArrayBuffer> | null;
  readonly removal_counter: Generated<number>;
  readonly created_at: number;
  readonly removed_at: number | null;
  readonly short_id: string | null;
  readonly origin: string | null;
  readonly redirect_uri: string | null;
  readonly secret_fingerprint: string | null;
}

interface ConnectionTableRow {
  readonly connection_id: string;
  readonly short_id: string;
  readonly connector_id: Generated<string>;
  readonly oauth_client_id: string;
  readonly key_id: string;
  readonly account_sealed: Uint8Array<ArrayBuffer> | null;
  readonly token_key_id: string | null;
  readonly refresh_token_sealed: Uint8Array<ArrayBuffer> | null;
  readonly status: string;
  readonly status_reason: string | null;
  readonly status_since: number;
  readonly last_success_at: number | null;
  readonly failures: number;
  readonly retry_at: number | null;
  readonly binding: Generated<string>;
  readonly removal_counter: Generated<number>;
  readonly created_at: number;
  readonly label_sealed: Uint8Array<ArrayBuffer> | null;

  // JSON arrays of short scope names, and of MissingScope
  readonly granted_scopes: Generated<string>;
  readonly missing_scopes: Generated<string>;
  readonly refresh_expires_at: number | null;
  readonly token_fingerprint: string | null;

  // when the user turned the connection off, or null while it is on
  readonly turned_off_at: number | null;
}

interface ConsentRequestRow {
  readonly consent_id: string;

  // SHA-256 of the state, which is never stored
  readonly state_hash: string;
  readonly device_session_id: string;
  readonly oauth_client_id: string;
  readonly connection_id: string | null;
  readonly key_id: string;
  readonly verifier_sealed: Uint8Array<ArrayBuffer>;
  readonly claimed_at: number | null;
  readonly created_at: number;
  readonly expires_at: number;
}

// A key that the user stored for a model profile, sealed under a key of its own.
interface StoredCredentialRow {
  readonly name: string;
  readonly key_id: string;
  readonly value_sealed: Uint8Array<ArrayBuffer>;
  readonly fingerprint: string;
  readonly updated_at: number;
}

interface KeyMarkRow {
  readonly key_id: string;
  readonly marked_at: number;
}

// One address of a connection's account, sealed under the connection's key as its account column
// is. A row never changes: a renewal that reaches a new address adds a row.
interface ConnectionAddressRow {
  readonly address_ref: string;
  readonly connection_id: string;
  readonly account_sealed: Uint8Array<ArrayBuffer>;
  readonly created_at: number;
}

export type ConnectionRow = Selectable<ConnectionTableRow>;

export type ConsentRow = Selectable<ConsentRequestRow>;

export type ClientRow = Selectable<OAuthClientRow>;

// mapped types, because Kysely's table map needs the index signature an interface lacks
export type ConnectionTables = CheckedTables<
  Readonly<{
    oauth_clients: OAuthClientRow;
    connections: ConnectionTableRow;
    consent_requests: ConsentRequestRow;
    key_marks: KeyMarkRow;
    stored_credentials: StoredCredentialRow;
    connection_addresses: ConnectionAddressRow;
  }>
>;

// Seams that a test build uses to hold the backend part way through a save, so a crash test kills
// the process at a named point. A release build never passes them.
export interface BackendHooks {
  // after the last check outside the write transaction, before it opens
  readonly beforeTokenWrite?: (credentialID: string) => Promise<void>;

  // after the save commits, before the caller removes the key the save replaced
  readonly afterTokenSaved?: (credentialID: string) => Promise<void>;

  // after a refresh's new key is made and marked, before the refresh's start record commits
  readonly afterKeyCreated?: (keyID: string) => Promise<void>;
}

export interface BackendOptions {
  readonly log: Log;
  readonly definitions: () => Definitions;

  // the credential log, which tells the sweep which refresh still names a new key
  readonly recorder: CredentialRecorder;
  readonly now: () => number;
  readonly hooks?: BackendHooks;
}

export interface ConnectionMissingScope {
  readonly scope: string;
  readonly reason: 'not_granted' | 'api_disabled';
}

// What a caller that keeps the outcome of an operation passes: whether an earlier try of the same
// operation began and never finished, and a step that runs inside the operation's last write
// transaction, so the outcome commits with the operation.
export interface OperationAttempt<Result> {
  readonly isRetry: boolean;
  readonly settle: (tx: WriteTransaction, result: Result) => Promise<void>;
}

export type RegisterClientResult =
  | { readonly kind: 'registered'; readonly client: string; readonly redirectURI: string }
  | { readonly kind: 'invalid_origin' }
  | { readonly kind: 'client_exists' };

export type RemoveClientResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'client_not_found' }
  | { readonly kind: 'client_in_use' };

export type StartConsentResult =
  | {
      readonly kind: 'started';
      readonly consentID: string;
      readonly consentURL: string;
      readonly expiresAt: number;
    }
  | { readonly kind: 'client_missing' }
  | { readonly kind: 'connection_not_found' };

export interface StartConsentInput {
  readonly deviceSessionID: string;
  readonly connection: string | null;

  // a consent that an earlier try of the same action began; its state and URL are made again
  readonly consentID?: string;
}

export interface ReadConsentSignInInput {
  readonly deviceSessionID: string;
  readonly state: string;
}

export interface ConsentSignIn {
  // the hash of the consent's state, which a passkey tap binds to in place of the state
  readonly stateHash: string;

  // whether the consent names no connection, so finishing it makes a new one
  readonly isNew: boolean;
}

export interface FinishConsentInput {
  readonly deviceSessionID: string;
  readonly state: string;
  readonly code: string | null;
  readonly error: string | null;
}

export type FinishConsentResult =
  | {
      readonly kind: 'finished';
      readonly connection: string;
      readonly missing: readonly ConnectionMissingScope[];
    }
  | { readonly kind: 'consent_not_found' }
  | { readonly kind: 'consent_refused' }
  | { readonly kind: 'token_exchange_failed'; readonly providerError: string | null }
  | { readonly kind: 'no_refresh_token' }
  | { readonly kind: 'account_mismatch' }
  | { readonly kind: 'forget_in_progress' };

export interface ForgetState {
  readonly erasure: 'pending' | 'done';

  // the sequence of the record that ended the erasure, which the backup state reads; null while it runs
  readonly finishedSequence: number | null;
  readonly revocation: 'pending' | 'confirmed' | 'refused' | 'unknown' | 'not_attempted';
}

// A connection that is not forgotten, as a background reader sees it.
export interface ConnectionState {
  readonly connectionID: string;

  // the short ID
  readonly connection: string;
  readonly status: 'active' | 'failing' | 'needs_consent' | 'expiring' | 'disconnected';
  readonly scopes: readonly string[];
}

export interface ListedConnection {
  readonly connection: string;
  readonly connector: string;

  // null for a forgotten connection
  readonly label: string | null;
  readonly account: string | null;
  readonly status:
    | 'active'
    | 'failing'
    | 'needs_consent'
    | 'expiring'
    | 'disconnected'
    | 'forgotten';
  readonly reason: 'unauthorised' | 'service_error' | 'no_answer' | null;
  readonly statusSince: number;
  readonly lastSuccessAt: number | null;
  readonly scopes: readonly string[];
  readonly missing: readonly ConnectionMissingScope[];
  readonly fingerprint: string | null;

  // null while the connection lives
  readonly forget: ForgetState | null;
}

// What a run's tool list and each of its calls read from the connections, from one read of the rows.
export interface ToolScope {
  // the tools that no live connection has all the scopes of
  readonly heldBack: readonly string[];

  // each connection that is not forgotten, as a tool's input offers it
  readonly connections: readonly ToolScopeConnection[];
}

export interface ToolScopeConnection {
  // the short ID
  readonly connection: string;

  // the owner's label, or the connector's ID when the connection has none
  readonly label: string;

  // the account's email, or empty when none can be read
  readonly account: string;
}

export type TurnConnectionResult =
  | { readonly kind: 'changed' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'connection_not_found' };

export type ForgetConnectionResult =
  | { readonly kind: 'forgotten'; readonly connectionID: string; readonly state: ForgetState }
  | { readonly kind: 'connection_not_found' };

export interface RegisteredClient {
  readonly client: string;

  // the client ID that Google gave, which is public
  readonly clientID: string;
  readonly origin: string;
  readonly redirectURI: string;
  readonly fingerprint: string;
}

export interface SetupReply {
  readonly steps: readonly {
    readonly id: string;
    readonly title: string;
    readonly body: string;
    readonly links: readonly { readonly label: string; readonly url: string }[];
    readonly input?: 'oauth_client';
  }[];
  readonly client: RegisteredClient | null;
}

// What a Google tool, attempt or check gets for one live connection.
export interface ConnectionContext {
  readonly connectionID: string;
  readonly connection: string;
  readonly account: string;
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;

  // Reads the connection's status now, and gives what the model learns while the status stops the
  // connection's calls, which only `needs_consent` does; null while they run. A tool's context notes
  // a call that this stops as one that failed during the break.
  readonly readUnavailable: () => Promise<ConnectionUnavailable | null>;
}
