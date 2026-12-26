import type { Migration, Projection, ReadTx, Scope, WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';

// Points at the event that set the key; the value stays sealed in that event's payload.
export interface ValueRow {
  readonly key: string;
  readonly seq: number;
  readonly event_id: string;
}

export interface AuditRow {
  readonly event_id: string;
  readonly subject_id: string;
  readonly version: number;
  readonly keys_json: string;
  readonly at_ms: number;
  readonly actor_id: string;
}

export type SettingsTables<Owner extends string, Type extends string> = Readonly<
  Record<`${Owner}_${Type}_values`, ValueRow> & Record<`${Owner}_${Type}_audit`, AuditRow>
>;

export interface TableNames {
  readonly values: string;
  readonly audit: string;
}

// Every table of an owner is an object type, as storage requires of a feature's tables.
export type TableShape<Tables> = { readonly [K in keyof Tables]: object };

export interface SettingsScope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> {
  readonly name: Owner;
  readonly tables: Tables;
  readonly subjects: `${Owner}.${Type}`;
}

// The parts of the kernel's read transaction settings uses, so any read transaction of the
// feature's scope fits.
export type SettingsReadTx<S extends Scope> = Pick<ReadTx<S>, 'db' | 'readPayloads'>;

// The parts of the kernel's write transaction settings uses, so any write transaction of the
// feature's scope fits, a worker's included.
export type SettingsWriteTx<S extends Scope> = Pick<
  WriteTx<S>,
  'db' | 'readPayloads' | 'append' | 'newSubject'
>;

export interface SettingsSpec<
  Owner extends string,
  Type extends string,
  Schema extends z.ZodObject,
> {
  readonly owner: Owner;
  readonly type: Type;
  readonly schema: Schema;
  readonly defaults: z.output<Schema>;
}

// A key whose stored value no longer parses against the schema reads as its default.
export interface SettingsIssue {
  readonly key: string;
  readonly message: string;
}

export interface SettingsRead<Values> {
  readonly values: Values;
  readonly version: number;
  readonly issues: readonly SettingsIssue[];
}

export interface PatchIssue {
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export type SettingsChange<Values> =
  | {
      readonly kind: 'applied';
      readonly values: Values;
      readonly version: number;
      readonly changed: readonly string[];
    }
  | { readonly kind: 'unchanged'; readonly values: Values; readonly version: number }
  | { readonly kind: 'stale'; readonly current: number }
  | { readonly kind: 'invalid'; readonly issues: readonly PatchIssue[] };

// base is the version the change was made from; without it the change applies to any version.
export interface ChangeOptions {
  readonly base?: number;
}

// One line per change: who changed which keys and when. It never holds a value.
export interface AuditLine {
  readonly version: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly keys: readonly string[];
}

export interface Settings<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Values,
> {
  readonly subjectType: `${Owner}.${Type}`;
  readonly migrations: readonly Migration[];
  readonly projection: Projection<Tables>;
  readonly read: (
    tx: SettingsReadTx<SettingsScope<Owner, Type, Tables>>,
  ) => Promise<SettingsRead<Values>>;
  readonly change: (
    tx: SettingsWriteTx<SettingsScope<Owner, Type, Tables>>,
    patch: unknown,
    options?: ChangeOptions,
  ) => Promise<SettingsChange<Values>>;
  readonly audit: (
    tx: SettingsReadTx<SettingsScope<Owner, Type, Tables>>,
  ) => Promise<readonly AuditLine[]>;
}
