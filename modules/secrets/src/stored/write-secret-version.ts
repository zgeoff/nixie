import type { PayloadOpened } from '@heynixie/kernel';
import { toTableReader } from '../tables/to-table-reader.ts';
import type { SecretScrub } from '../types.ts';
import { readIsWithdrawn } from './read-secret-value.ts';
import type {
  SecretReplace,
  SecretRow,
  SecretTableNames,
  SecretsScope,
  SecretsWriteTx,
  TableShape,
} from './types.ts';

export interface SecretContext<Owner extends string, Type extends string> {
  readonly subjectType: `${Owner}.${Type}`;
  readonly kind: `${Owner}.${Type}-stored`;
  readonly renewalKind: `${Owner}.${Type}-renewal`;
  readonly names: SecretTableNames;
  readonly scrub: SecretScrub;
}

// What the event seals: the value, and the label the user wrote for it, which is null once a
// replace finds the version before it damaged.
export interface SealedSecret {
  readonly value: string;
  readonly label: string | null;
}

export interface SecretVersion {
  readonly ref: string;
  readonly version: number;
  readonly change: 'created' | 'replaced' | 'withdrawn';
  readonly isUnsure?: boolean;
}

// Each version sits under a subject of its own, so a later erase of a replaced version leaves the
// current one.
export async function writeSecretVersion<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  sealed: SealedSecret,
  version: SecretVersion,
): Promise<void> {
  if (sealed.value === '') {
    throw new Error('a secret value is never empty');
  }

  context.scrub.add(sealed.value);

  await tx.append({
    kind: context.kind,
    subject: tx.newSubject(context.subjectType),
    clear: { secret: { ...version } },
    payload: { value: sealed.value, label: sealed.label },
  });
}

export interface SecretReplaceRequest {
  readonly ref: string;
  readonly value: string;
  readonly base: number;
}

// Compare-and-set against the version the caller read, so an earlier refresh can't overwrite a
// renewed or forgotten secret. The replaced version is forgotten in the same write, so its value
// leaves the log; its audit line stays.
export async function writeSecretReplace<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  request: SecretReplaceRequest,
): Promise<SecretReplace> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(context.names.current)
    .selectAll()
    .where('ref', '=', request.ref)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'missing' };
  }

  const isWithdrawn = await readIsWithdrawn(tx, context.names, row.event_id);

  if (isWithdrawn) {
    return { kind: 'missing' };
  }

  if (row.version !== request.base) {
    return { kind: 'stale', current: row.version };
  }

  const opened = await tx.readPayload(row.event_id);

  const label = readSealedLabel(opened);
  const version = row.version + 1;

  await writeSecretVersion(
    tx,
    context,
    { value: request.value, label },
    {
      ref: row.ref,
      version,
      change: 'replaced',
    },
  );

  // The log refuses to erase a record it can't open, so a damaged version stays, sealed and unread.
  if (opened.kind === 'present') {
    await tx.forget({ type: context.subjectType, id: row.subject_id });
  }

  return { kind: 'applied', version };
}

// Moves the value to a version that only its last use reads, and forgets the one before it.
export async function writeSecretWithdrawal<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  ref: string,
): Promise<SecretReplace> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(context.names.current)
    .selectAll()
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'missing' };
  }

  const opened = await tx.readPayload(row.event_id);
  const isWithdrawn = await readIsWithdrawn(tx, context.names, row.event_id);

  if (isWithdrawn || opened.kind !== 'present' || typeof opened.payload['value'] !== 'string') {
    return { kind: 'missing' };
  }

  const version = row.version + 1;
  const sealed = { value: opened.payload['value'], label: readSealedLabel(opened) };

  await writeSecretVersion(tx, context, sealed, {
    ref,
    version,
    change: 'withdrawn',
    isUnsure: row.is_unsure === 1,
  });

  await tx.forget({ type: context.subjectType, id: row.subject_id });

  return { kind: 'applied', version };
}

function readSealedLabel(opened: PayloadOpened): string | null {
  if (opened.kind !== 'present' || typeof opened.payload['label'] !== 'string') {
    return null;
  }

  return opened.payload['label'];
}
