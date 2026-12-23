import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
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

// The current version, a withdrawn one included, which only a last use may send. An erased or
// forgotten secret is missing; a damaged one throws, so nothing is sent and the damage is never
// read as a forget.
export async function readSecretVersion<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretReader<Owner, Type, Tables>,
  names: SecretTableNames,
  ref: string,
): Promise<SecretVersionRead> {
  const row = await readCurrentRow(tx, names, ref);

  if (row === undefined) {
    return { kind: 'missing' };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind === 'erased') {
    return { kind: 'missing' };
  }

  return {
    kind: 'present',
    value: parseSealedValue(opened),
    version: row.version,
    isWithdrawn: row.change === 'withdrawn',
    isUnsure: row.is_unsure === 1,
    isEnded: row.is_ended === 1,
  };
}

interface DbHolder {
  readonly db: object;
}

type CurrentRow = Pick<
  SecretRow,
  'event_id' | 'version' | 'is_unsure' | 'is_ended' | 'subject_id'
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
    .select(['event_id', 'version', 'is_unsure', 'is_ended', 'subject_id'])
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

// The value a present payload seals. A damaged payload throws, so nothing is sent.
function parseSealedValue(opened: Exclude<PayloadOpened, { readonly kind: 'erased' }>): string {
  if (opened.kind === 'damaged') {
    throw new Error(`the stored secret is damaged: ${opened.detail}`);
  }

  const value = opened.payload['value'];

  if (typeof value !== 'string') {
    throw new TypeError('the stored secret is damaged: its payload holds no value');
  }

  return value;
}

// The sealed label of one version, or null when its payload can't be opened.
export function findSecretLabel(opened: PayloadOpened | undefined): string | null {
  return findSealedText(opened, 'label');
}

// The short ID sealed with one version, or null when its feature gave none.
export function findSecretShortID(opened: PayloadOpened | undefined): string | null {
  return findSealedText(opened, 'shortID');
}

function findSealedText(
  opened: PayloadOpened | undefined,
  field: 'label' | 'shortID',
): string | null {
  const text = opened?.kind === 'present' ? opened.payload[field] : null;

  return typeof text === 'string' ? text : null;
}
