import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { toTableReader } from '../tables/to-table-reader.ts';
import type { SecretRead } from '../types.ts';
import { findSecretPayload } from './find-secret-payload.ts';
import { parseSealedValue } from './parse-sealed-value.ts';
import type {
  SecretAuditRow,
  SecretRow,
  SecretTableNames,
  SecretsScope,
  TableShape,
} from './types.ts';

type SecretReader<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
> = Pick<ReadTx<SecretsScope<Owner, Type, Tables>>, 'db' | 'readPayload'>;

interface StoredAs {
  // the kind of the event that seals each version
  readonly kind: string;
  readonly names: SecretTableNames;
}

// Opens the current version's sealed value.
export async function readSecretValue<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(tx: SecretReader<Owner, Type, Tables>, storedAs: StoredAs, ref: string): Promise<SecretRead> {
  const read = await readSecretVersion(tx, storedAs, ref);

  if (read.kind === 'locked' || read.kind === 'key-pair') {
    return read;
  }

  return read.kind === 'present' && !read.isWithdrawn
    ? { kind: 'present', value: read.value }
    : { kind: 'missing' };
}

export type SecretVersionRead =
  | {
      readonly kind: 'present';
      readonly value: string;
      readonly version: number;
      readonly isWithdrawn: boolean;
      readonly isUnsure: boolean;
      readonly isEnded: boolean;
    }
  | { readonly kind: 'missing' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'key-pair' };

// The current version, a withdrawn one included, which only a last use may send. An erased or
// forgotten secret is missing; a damaged one throws, so nothing is sent and the damage is never
// read as a forget.
export async function readSecretVersion<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretReader<Owner, Type, Tables>,
  storedAs: StoredAs,
  ref: string,
): Promise<SecretVersionRead> {
  const row = await readCurrentRow(tx, storedAs.names, ref);

  if (row === undefined) {
    return { kind: 'missing' };
  }

  if (row.lock_id !== null) {
    return { kind: 'locked' };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind === 'erased') {
    return { kind: 'missing' };
  }

  if (findSigningKey(storedAs.kind, opened) !== null) {
    return { kind: 'key-pair' };
  }

  return {
    kind: 'present',
    value: parseSealedValue(storedAs.kind, opened),
    version: row.version,
    isWithdrawn: row.change === 'withdrawn',
    isUnsure: row.is_unsure === 1,
    isEnded: row.is_ended === 1,
  };
}

// The private half of a kept key pair, or null for any other secret and one that is gone.
export async function readSigningKey<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(tx: SecretReader<Owner, Type, Tables>, storedAs: StoredAs, ref: string): Promise<string | null> {
  const row = await readCurrentRow(tx, storedAs.names, ref);

  if (row === undefined) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  return findSigningKey(storedAs.kind, opened);
}

function findSigningKey(eventKind: string, opened: PayloadOpened): string | null {
  return findSecretPayload(eventKind, opened)?.signingKey ?? null;
}

interface DbHolder {
  readonly db: object;
}

type CurrentRow = Pick<
  SecretRow,
  'event_id' | 'version' | 'is_unsure' | 'is_ended' | 'subject_id' | 'lock_id'
> &
  Pick<SecretAuditRow, 'change'>;

// The current version's row, with the change that made it, so a withdrawn one reads as such.
export async function readCurrentRow(
  tx: DbHolder,
  names: SecretTableNames,
  ref: string,
): Promise<CurrentRow | undefined> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(names.current)
    .select(['event_id', 'version', 'is_unsure', 'is_ended', 'subject_id', 'lock_id'])
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (row === undefined) {
    return undefined;
  }

  const line = await toTableReader<SecretAuditRow>(tx.db)
    .selectFrom(names.audit)
    .select('change')
    .where('event_id', '=', row.event_id)
    .executeTakeFirst();

  invariant(line !== undefined, 'the projection writes the audit line with the current row');

  return { ...row, change: line.change };
}
