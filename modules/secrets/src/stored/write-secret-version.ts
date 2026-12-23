import type { SecretScrub } from '../types.ts';
import { buildSecretMark } from './build-secret-mark.ts';
import { findSecretShortID } from './find-secret-short-id.ts';
import { findSecretLabel, readCurrentRow } from './read-secret-value.ts';
import type {
  SecretReplace,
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
export interface SecretPayload {
  readonly value: string;
  readonly label: string | null;
  readonly shortID: string | null;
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
  sealed: SecretPayload,
  version: SecretVersion,
): Promise<void> {
  if (sealed.value === '') {
    throw new Error('a secret value is never empty');
  }

  context.scrub.add(sealed.value, { mark: buildSecretMark(version.ref, sealed.shortID) });

  await tx.append({
    kind: context.kind,
    subject: tx.newSubject(context.subjectType),
    clear: { secret: { ...version } },
    payload: {
      value: sealed.value,
      label: sealed.label,
      ...(sealed.shortID === null ? {} : { shortID: sealed.shortID }),
    },
  });
}

export interface SecretReplaceRequest {
  readonly ref: string;
  readonly value: string;
  readonly base: number;

  // What becomes of the value replaced. A sign-in that nixie renews by itself drops it, which counts
  // as no forget.
  readonly old: 'forgotten' | 'dropped';
}

// Compare-and-set against the version the caller read, so an earlier refresh can't overwrite a
// renewed or forgotten secret. The replaced value leaves the log in the same write; its audit line
// stays.
export async function writeSecretReplace<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  request: SecretReplaceRequest,
): Promise<SecretReplace> {
  const row = await readCurrentRow(tx, context.names, request.ref);

  if (row === undefined || row.change === 'withdrawn') {
    return { kind: 'missing' };
  }

  if (row.version !== request.base) {
    return { kind: 'stale', current: row.version };
  }

  const opened = await tx.readPayload(row.event_id);

  const label = findSecretLabel(opened);
  const shortID = findSecretShortID(opened);
  const version = row.version + 1;

  await writeSecretVersion(
    tx,
    context,
    { value: request.value, label, shortID },
    {
      ref: request.ref,
      version,
      change: 'replaced',
    },
  );

  const replaced = { type: context.subjectType, id: row.subject_id };

  await (request.old === 'dropped' ? tx.dropWords(replaced) : tx.forget(replaced));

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
  const row = await readCurrentRow(tx, context.names, ref);

  if (row === undefined || row.change === 'withdrawn') {
    return { kind: 'missing' };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present' || typeof opened.payload['value'] !== 'string') {
    return { kind: 'missing' };
  }

  const version = row.version + 1;

  const sealed = {
    value: opened.payload['value'],
    label: findSecretLabel(opened),
    shortID: findSecretShortID(opened),
  };

  await writeSecretVersion(tx, context, sealed, {
    ref,
    version,
    change: 'withdrawn',
    isUnsure: row.is_unsure === 1,
  });

  await tx.forget({ type: context.subjectType, id: row.subject_id });

  return { kind: 'applied', version };
}
