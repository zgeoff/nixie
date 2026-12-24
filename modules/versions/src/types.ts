import type {
  JsonObject,
  Migration,
  NewEvent,
  Projection,
  ReadTx,
  Scope,
  SubjectRef,
  WriteTx,
} from '@heynixie/kernel';
import type { z } from 'zod';
import type { versionsKey } from './constants.ts';

export type ChangeKind = 'write' | 'edit' | 'retire' | 'restore' | 'flag';

export interface ItemRow {
  readonly item_id: string;
  readonly short_id: string;
  readonly version: number;
  readonly first_version: number;
  readonly event_id: string;
  readonly is_retired: number;
  readonly is_forgotten: number;
  readonly created_at_ms: number;
  readonly changed_at_ms: number;
}

export interface VersionRow {
  readonly item_id: string;
  readonly version: number;
  readonly event_id: string;
  readonly at_ms: number;
  readonly actor_id: string;
  readonly is_erased: number;
  readonly references_json: string;
  readonly clear_json: string;
}

export interface ChangeRow {
  readonly change_id: string;
  readonly item_id: string;
  readonly seq: number;
  readonly kind: ChangeKind;
  readonly version: number;
  readonly flag: string | null;
  readonly is_on: number | null;
  readonly undoes: string | null;
  readonly at_ms: number;
  readonly actor_id: string;
}

export interface FlagRow {
  readonly item_id: string;
  readonly flag: string;
}

export type VersionsTables<Owner extends string, Type extends string> = Readonly<
  Record<`${Owner}_${Type}_items`, ItemRow> &
    Record<`${Owner}_${Type}_versions`, VersionRow> &
    Record<`${Owner}_${Type}_changes`, ChangeRow> &
    Record<`${Owner}_${Type}_flags`, FlagRow>
>;

export interface TableNames {
  readonly items: string;
  readonly versions: string;
  readonly changes: string;
  readonly flags: string;
}

// Every table of an owner is an object type, as storage requires of a feature's tables.
export type TableShape<Tables> = { readonly [K in keyof Tables]: object };

export interface VersionsScope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> {
  readonly name: Owner;
  readonly tables: Tables;
  readonly subjects: `${Owner}.${Type}`;
}

// The parts of the kernel's write transaction the helpers use, so any write transaction of the
// feature's scope fits, a worker's included.
export type VersionsWriteTx<S extends Scope> = Pick<
  WriteTx<S>,
  keyof ReadTx<S> | 'append' | 'newSubject'
>;

export interface Versioned<Body> {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
  readonly firstVersion: number;
  readonly state: 'active' | 'retired';
  readonly flags: readonly string[];
  readonly atMs: number;
  readonly actorID: string;
  readonly eventID: string;
  readonly body: Body;
}

export type VersionsResult<Body> =
  | { readonly kind: 'applied'; readonly item: Versioned<Body>; readonly changeID: string }
  | { readonly kind: 'unchanged'; readonly item: Versioned<Body> }
  | { readonly kind: 'stale'; readonly current: number }
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly eventID: string; readonly detail: string }
  | { readonly kind: 'refused'; readonly code: string; readonly message: string };

export type ItemRead<Body> =
  | { readonly kind: 'found'; readonly item: Versioned<Body> }
  | { readonly kind: 'missing' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'damaged'; readonly eventID: string; readonly detail: string };

export interface ItemHead {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
  readonly firstVersion: number;
  readonly state: 'active' | 'retired';
  readonly flags: readonly string[];
  readonly createdAtMs: number;
  readonly changedAtMs: number;

  // The log's place of its last change of any kind, which tells what came later though the clock moves.
  readonly changedSeq: number;
}

export interface VersionHead {
  readonly version: number;
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly isForgotten: boolean;
}

export interface ChangeHead {
  readonly changeID: string;
  readonly kind: ChangeKind;
  readonly version: number;
  readonly flag: { readonly name: string; readonly on: boolean } | null;
  readonly undoes: string | null;
  readonly atMs: number;
  readonly actorID: string;
}

export interface ListFilter<Flag extends string = string> {
  // active when absent
  readonly state?: 'active' | 'retired' | 'any';
  readonly flag?: Flag;
  readonly limit?: number;

  // the last head of the page before, to read the next page
  readonly after?: ItemHead | undefined;
}

export interface Change<Body> {
  readonly kind: ChangeKind;
  readonly item: SubjectRef | null;
  readonly before: Versioned<Body> | null;

  // the body after an edit or a write, or null when the body stays
  readonly after: Body | null;
  readonly flag: { readonly name: string; readonly on: boolean } | null;
  readonly undoes: string | null;
}

// base is the version the change was made from
export interface EditRequest<Body> {
  readonly base: number;
  readonly body: Body;
}

export interface FlagRequest<Flag extends string> {
  readonly base: number;
  readonly name: Flag;
  readonly on: boolean;
}

export interface CheckRefusal {
  readonly code: string;
  readonly message: string;
}

export interface ChangeOptions {
  readonly references?: readonly Reference[];

  // the feature's own envelope fields; the key versions is the helpers' own
  readonly clear?: JsonObject;
}

export interface WriteOptions<Flag extends string> extends ChangeOptions {
  readonly flags?: readonly Flag[];
}

export interface VersionedSpec<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
  Undo extends boolean,
> {
  readonly owner: Owner;
  readonly type: Type;
  readonly body: z.ZodType<Body>;
  readonly flags?: readonly Flag[];
  readonly undo: Undo;
  readonly check?: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    change: Change<Body>,
  ) => Promise<CheckRefusal | null>;
}

export interface VersionedCore<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
> {
  readonly subjectType: `${Owner}.${Type}`;
  readonly migrations: readonly Migration[];
  readonly projection: Projection<Tables>;
  readonly write: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    body: Body,
    options?: WriteOptions<Flag>,
  ) => Promise<VersionsResult<Body>>;
  readonly edit: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
    edit: EditRequest<Body>,
    options?: ChangeOptions,
  ) => Promise<VersionsResult<Body>>;
  readonly retire: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
    base: number,
    options?: ChangeOptions,
  ) => Promise<VersionsResult<Body>>;
  readonly restore: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
    base: number,
    options?: ChangeOptions,
  ) => Promise<VersionsResult<Body>>;
  readonly flag: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
    flag: FlagRequest<Flag>,
    options?: ChangeOptions,
  ) => Promise<VersionsResult<Body>>;
  readonly read: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
    version?: number,
  ) => Promise<ItemRead<Body>>;

  // What read gives for each item's current version, in the order given, in a few statements for the
  // whole batch.
  readonly readMany: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    items: readonly SubjectRef[],
  ) => Promise<readonly ItemRead<Body>[]>;
  readonly list: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    filter?: ListFilter<Flag>,
  ) => Promise<readonly ItemHead[]>;
  readonly history: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
  ) => Promise<readonly VersionHead[]>;
  readonly changes: (
    tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
    item: SubjectRef,
  ) => Promise<readonly ChangeHead[]>;
  readonly [versionsKey]: VersionsInternals<Owner, Type, Tables, Body, Flag>;
}

export interface VersionedUndo<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
> {
  readonly undo: (
    tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
    changeID: string,
    options?: ChangeOptions,
  ) => Promise<VersionsResult<Body>>;
}

// What the import entry needs from a versioned type, kept off its public helpers.
interface VersionsInternals<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
> {
  readonly spec: VersionedSpec<Owner, Type, Tables, Body, Flag, boolean>;
  readonly names: TableNames;
}

export type Reference = NonNullable<NewEvent['references']>[number];

export type ProjectedEvent = Parameters<Projection<object>['apply']>[1];
