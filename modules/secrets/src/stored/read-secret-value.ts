import type { ReadTx } from '@heynixie/kernel';
import { toTableReader } from '../tables/to-table-reader.ts';
import type { SecretRead } from '../types.ts';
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

// Opens the current version's sealed value.
export async function readSecretValue<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretReader<Owner, Type, Tables>,
  names: SecretTableNames,
  ref: string,
): Promise<SecretRead> {
  const read = await readSecretVersion(tx, names, ref);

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
  | { readonly kind: 'missing' };

// The current version, a withdrawn one included, which only a last use may send.
export async function readSecretVersion<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretReader<Owner, Type, Tables>,
  names: SecretTableNames,
  ref: string,
): Promise<SecretVersionRead> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(names.current)
    .select(['event_id', 'version', 'is_unsure', 'is_ended'])
    .where('ref', '=', ref)
    .executeTakeFirst();

  const sealed = await readSecretPayload(tx, names, ref);

  if (row === undefined || sealed.kind === 'missing') {
    return { kind: 'missing' };
  }

  return {
    kind: 'present',
    value: sealed.value,
    version: row.version,
    isWithdrawn: await readIsWithdrawn(tx, names, row.event_id),
    isUnsure: row.is_unsure === 1,
    isEnded: row.is_ended === 1,
  };
}

interface DbHolder {
  readonly db: object;
}

export async function readIsWithdrawn(
  tx: DbHolder,
  names: SecretTableNames,
  eventID: string,
): Promise<boolean> {
  const line = await toTableReader<SecretAuditRow>(tx.db)
    .selectFrom(names.audit)
    .select('change')
    .where('event_id', '=', eventID)
    .executeTakeFirst();

  return line?.change === 'withdrawn';
}

type SecretPayloadRead =
  | { readonly kind: 'present'; readonly value: string; readonly label: string | null }
  | { readonly kind: 'missing' };

// Opens the current version's sealed payload. An erased or forgotten secret is missing; a damaged
// one throws, so the bound fetch sends nothing and the damage is never read as a forget.
async function readSecretPayload<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretReader<Owner, Type, Tables>,
  names: SecretTableNames,
  ref: string,
): Promise<SecretPayloadRead> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(names.current)
    .select('event_id')
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'missing' };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind === 'erased') {
    return { kind: 'missing' };
  }

  if (opened.kind === 'damaged') {
    throw new Error(`the stored secret is damaged: ${opened.detail}`);
  }

  const value = opened.payload['value'];
  const label = opened.payload['label'];

  if (typeof value !== 'string' || (typeof label !== 'string' && label !== null)) {
    throw new TypeError('the stored secret is damaged: its payload holds no value or label');
  }

  return { kind: 'present', value, label };
}

// The sealed label of one version, or null when its payload can't be opened.
export async function readSecretLabel<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(tx: SecretReader<Owner, Type, Tables>, eventID: string): Promise<string | null> {
  const opened = await tx.readPayload(eventID);

  if (opened.kind !== 'present' || typeof opened.payload['label'] !== 'string') {
    return null;
  }

  return opened.payload['label'];
}
