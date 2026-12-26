import type { Migration, Projection, ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import type { SecretRead, SecretScrub, SecretSource, ValueShape } from '../types.ts';
import type { LastSource, SecretSlot } from '../use/types.ts';

export type SecretRef = string & { readonly __secret: true };

export interface SecretRow {
  readonly ref: string;
  readonly subject_id: string;
  readonly version: number;
  readonly event_id: string;
  readonly seq: number;

  // 1 while a renewal was sent and nixie doesn't know what the provider made of it
  readonly is_unsure: number;

  // 1 once the provider said that it accepts this version no more
  readonly is_ended: number;

  // When the provider last gave a token for this version, or when it was put, whichever is later
  readonly renewed_at_ms: number;

  // the key that seals the value, or null for a value that nixie can open
  readonly key_id: string | null;
}

export type SecretChange = 'created' | 'replaced' | 'withdrawn' | 'sealed' | 'opened';

export interface SecretAuditRow {
  readonly event_id: string;
  readonly ref: string;
  readonly subject_id: string;
  readonly version: number;
  readonly change: SecretChange;
  readonly at_ms: number;
  readonly actor_id: string;
}

// What the event seals: the value, and the label the user wrote for it, which is null once the
// secret is removed, or a replace finds the version before it damaged.
export interface SecretPayload {
  readonly value: string;
  readonly label: string | null;
  readonly shortID: string | null;
}

// A value under a key that nixie keeps nowhere in the open, and what the seal binds it to.
export interface SealedValue {
  readonly text: string;
  readonly boundTo: string;
}

// The same for a value that nixie can't open. null once it was removed.
export interface SealedPayload {
  readonly sealed: SealedValue | null;
  readonly label: string | null;
  readonly shortID: string | null;
}

// What a stored version turned out to hold, with null for each text that can't be read.
export interface OpenedSecret {
  readonly value: string | null;

  // The private half of a key pair, which has no value.
  readonly signingKey: string | null;
  readonly label: string | null;
  readonly shortID: string | null;
  readonly sealed: SealedValue | null;
}

export type SecretsTables<Owner extends string, Type extends string> = Readonly<
  Record<`${Owner}_${Type}_current`, SecretRow> & Record<`${Owner}_${Type}_audit`, SecretAuditRow>
>;

export interface SecretTableNames {
  readonly current: string;
  readonly audit: string;
}

export interface SecretKinds {
  readonly stored: string;
  readonly renewal: string;
}

export type TableShape<Tables> = { readonly [K in keyof Tables]: object };

export interface SecretsScope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> {
  readonly name: Owner;
  readonly tables: Tables;
  readonly subjects: `${Owner}.${Type}`;
}

// The parts of the kernel's read transaction stored secrets use, so any read transaction of the
// feature's scope fits.
export type SecretsReadTx<S extends Scope> = Pick<
  ReadTx<S>,
  'db' | 'fingerprint' | 'readPayload' | 'readPayloads'
>;

export type SecretsWriteTx<S extends Scope> = Pick<
  WriteTx<S>,
  | 'db'
  | 'fingerprint'
  | 'readPayload'
  | 'readPayloads'
  | 'append'
  | 'newSubject'
  | 'newID'
  | 'forget'
  | 'dropWords'
>;

// The read a prepare, a worker or a send attempt gets, which opens a read transaction.
export type ReadWork<S extends Scope> = <T>(
  work: (tx: SecretsReadTx<S>) => Promise<T>,
) => Promise<T>;

// The write a worker gets, which opens a write transaction.
type WriteWork<S extends Scope> = <T>(work: (tx: SecretsWriteTx<S>) => Promise<T>) => Promise<T>;

interface SlotAccess<S extends Scope> {
  readonly read: ReadWork<S>;
  readonly write: WriteWork<S>;
}

export interface SecretsSpec<Owner extends string, Type extends string> {
  readonly owner: Owner;
  readonly type: Type;

  // The host's scrub. Each value created, replaced or found at start is added to it, so a reply
  // that echoes a value is scrubbed before any request reads it.
  readonly scrub: SecretScrub;
}

export type SecretReplace =
  | { readonly kind: 'applied'; readonly version: number }
  | { readonly kind: 'stale'; readonly current: number }
  | { readonly kind: 'missing' };

// The owner sees the label, never the value. The label is sealed with the value, so it is null when
// that payload is damaged.
interface SecretHead {
  readonly ref: SecretRef;
  readonly label: string | null;
  readonly version: number;

  // The provider accepts it no more, so nothing sends it until a new value replaces it.
  readonly isEnded: boolean;

  // The scrub leaves the value alone, so a reply that repeats it shows it. False when the payload
  // is damaged, because no value of it can be sent. null for a sealed value, whose length nixie can't
  // tell.
  readonly isTooShortToScrub: boolean | null;
  readonly keyID: string | null;
  readonly isKeyPair: boolean;

  // A few digits that differ for two values. null for one that can't be read, and for a sealed one,
  // because nixie could try every short value against them.
  readonly fingerprint: string | null;
}

interface SecretAuditLine {
  readonly version: number;
  readonly change: SecretChange;
  readonly atMs: number;
  readonly actorID: string;
}

interface SecretMeta {
  readonly label: string;

  // The short ID of the record that the secret belongs to, for the mark that takes its place.
  readonly shortID?: string | null | undefined;

  // Starts the ref, for a store that holds the secrets of several holders.
  readonly prefix?: string;
}

// A sealed secret, and the key that seals it.
interface KeyedRef {
  readonly ref: SecretRef;
  readonly keyID: string;
}

interface SealedRecord extends KeyedRef {
  readonly sealed: SealedValue | null;
}

export interface RenewedAt {
  readonly ref: SecretRef;
  readonly renewedAtMs: number;
  readonly isEnded: boolean;
}

interface SecretReplaceOptions {
  readonly old?: 'dropped' | 'forgotten';
  readonly base: number;
}

export interface StoredSecrets<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> {
  readonly subjectType: `${Owner}.${Type}`;
  readonly migrations: readonly Migration[];
  readonly projection: Projection<Tables>;
  readonly create: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    value: string,
    meta: SecretMeta,
  ) => Promise<SecretHead>;

  // Keeps a new value sealed from the start. seal gets the new ref, which it binds the value to.
  readonly createSealed: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    keyID: string,
    meta: SecretMeta,
    seal: (ref: SecretRef) => SealedValue,
  ) => Promise<SecretRef>;

  // Keeps the private half of a key pair, which nothing but readSigningKey reads.
  readonly createKeyPair: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    privateKey: string,
    meta: SecretMeta,
  ) => Promise<SecretRef>;

  // The private half of a kept key pair, or null for any other secret and one that is gone.
  readonly readSigningKey: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<string | null>;
  readonly replace: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
    value: string,
    options: SecretReplaceOptions,
  ) => Promise<SecretReplace>;

  // Puts a value that nixie can't open in place of the one it holds, and forgets that one.
  readonly seal: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
    keyID: string,
    sealed: SealedValue,
  ) => Promise<SecretReplace>;

  // Puts the opened value of a sealed secret in place of the sealed one.
  readonly open: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
    value: string,
  ) => Promise<SecretReplace>;

  // Those of these refs that are sealed, or all under one key, oldest first. One whose
  // sealed value can't be read has null for it.
  readonly listSealed: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    only: { readonly keyID: string } | { readonly refs: readonly string[] },
  ) => Promise<readonly SealedRecord[]>;
  readonly list: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
  ) => Promise<readonly SecretHead[]>;
  readonly audit: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<readonly SecretAuditLine[]>;

  // The version of one kept secret, without opening any value; null once it is withdrawn or gone.
  readonly readKeptVersion: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<number | null>;

  // Adds every value the log holds for this feature to the host's scrub, once at start, each whole
  // and in the parts that its secret has now, and whole alone without findShape. Returns no value.
  // With only, it adds the values of that one secret, as a start would.
  readonly readIntoScrub: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    findShape?: (ref: SecretRef) => ValueShape | undefined,
    only?: SecretRef,
  ) => Promise<void>;

  // The key of every sealed secret, without opening any value, oldest first.
  readonly listKeyIDs: (
    tx: Pick<SecretsReadTx<SecretsScope<Owner, Type, Tables>>, 'db'>,
  ) => Promise<readonly KeyedRef[]>;

  // The key that seals a kept secret, or null.
  readonly readKeyID: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: string,
  ) => Promise<string | null>;

  // Every present value that nixie can open, by the ref of its secret.
  readonly readValues: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
  ) => Promise<ReadonlyMap<SecretRef, string>>;

  // The value of one kept secret that nixie can open.
  readonly readValue: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: string,
  ) => Promise<SecretRead>;
  readonly source: (
    ref: SecretRef,
    read: ReadWork<SecretsScope<Owner, Type, Tables>>,
  ) => SecretSource;

  // Ends the secret's use: from this commit every source reads it as missing. Its value stays
  // sealed for one last use, such as revoking it, until erase.
  readonly withdraw: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<SecretReplace>;

  // Erases the secret at once, with no last use, and leaves the record of each action that wrote or
  // read it.
  readonly drop: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<boolean>;

  // When each kept secret was last renewed or put, without opening any value, oldest first.
  readonly listRenewedAt: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
  ) => Promise<readonly RenewedAt[]>;

  // Each withdrawn secret that nobody has erased yet, oldest first.
  readonly listWithdrawn: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
  ) => Promise<readonly SecretRef[]>;
  readonly erase: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
  ) => Promise<void>;

  // Reads a withdrawn secret, and only that, for its last use.
  readonly lastSource: (
    ref: SecretRef,
    read: ReadWork<SecretsScope<Owner, Type, Tables>>,
  ) => LastSource;
  readonly slot: (
    ref: SecretRef,
    access: SlotAccess<SecretsScope<Owner, Type, Tables>>,
  ) => SecretSlot;
}

// What reads one stored secret needs of a transaction.
export type SecretReader<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> = Pick<ReadTx<SecretsScope<Owner, Type, Tables>>, 'db' | 'readPayload'>;

// Where the versions of a secret are kept.
export interface StoredAs {
  // the kind of the event that seals each version
  readonly kind: string;
  readonly names: SecretTableNames;
}
