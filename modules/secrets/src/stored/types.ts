import type { Migration, Projection, ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import type { CardPart, SecretRead, SecretScrub, SecretSource } from '../types.ts';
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
}

export interface SecretAuditRow {
  readonly event_id: string;
  readonly ref: string;
  readonly subject_id: string;
  readonly version: number;
  readonly change: 'created' | 'replaced' | 'withdrawn';
  readonly at_ms: number;
  readonly actor_id: string;
}

// What the event seals: the value, and the label the user wrote for it, which is null once a
// replace finds the version before it damaged.
export interface SecretPayload {
  readonly value: string;
  readonly label: string | null;
  readonly shortID: string | null;
}

// What a stored version turned out to hold, with null for each text that can't be read.
export interface OpenedSecret {
  readonly value: string | null;
  readonly label: string | null;
  readonly shortID: string | null;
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
export type SecretsReadTx<S extends Scope> = Pick<ReadTx<S>, 'db' | 'readPayload' | 'readPayloads'>;

export type SecretsWriteTx<S extends Scope> = Pick<
  WriteTx<S>,
  'db' | 'readPayload' | 'readPayloads' | 'append' | 'newSubject' | 'newID' | 'forget' | 'dropWords'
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
  // is damaged, because no value of it can be sent.
  readonly isTooShortToScrub: boolean;
}

interface SecretAuditLine {
  readonly version: number;
  readonly change: 'created' | 'replaced' | 'withdrawn';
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

export interface RenewedAt {
  readonly ref: SecretRef;
  readonly renewedAtMs: number;
  readonly isEnded: boolean;
}

interface SecretReplaceOptions {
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
  readonly replace: (
    tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
    value: string,
    options: SecretReplaceOptions,
  ) => Promise<SecretReplace>;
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

  // Adds every value the log holds for this feature to the host's scrub, once at start, each as the
  // part of a card that its secret is now, and as no card's without findCardPart. Returns no value.
  // With only, it adds the values of that one secret, as a start would.
  readonly readIntoScrub: (
    tx: SecretsReadTx<SecretsScope<Owner, Type, Tables>>,
    findCardPart?: (ref: SecretRef) => CardPart | undefined,
    only?: SecretRef,
  ) => Promise<void>;

  // The value in the caller's own transaction, for one that must agree with what else it reads.
  readonly readValue: (
    tx: ReadTx<SecretsScope<Owner, Type, Tables>>,
    ref: SecretRef,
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
