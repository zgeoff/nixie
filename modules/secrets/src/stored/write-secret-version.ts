import type { SecretScrub } from '../types.ts';
import { buildSecretMark } from './build-secret-mark.ts';
import { findSecretPayload } from './find-secret-payload.ts';
import { readCurrentRow } from './read-secret-value.ts';
import type {
  LockedPayload,
  LockedValue,
  SecretChange,
  SecretPayload,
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

export interface SecretVersion {
  readonly ref: string;
  readonly version: number;
  readonly change: SecretChange;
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

interface LockedVersion extends SecretVersion {
  // left out for a removed one, which no lock holds any more
  readonly lockID?: string;
}

// The same for a value that nixie can't open, which the scrub can't know.
export async function writeLockedVersion<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  sealed: LockedPayload,
  version: LockedVersion,
): Promise<void> {
  await tx.append({
    kind: context.kind,
    subject: tx.newSubject(context.subjectType),
    clear: { secret: { ...version } },
    payload: {
      label: sealed.label,
      ...(sealed.locked === null ? {} : { locked: { ...sealed.locked } }),
      ...(sealed.shortID === null ? {} : { shortID: sealed.shortID }),
    },
  });
}

// Keeps the private half of a new key pair. Nothing sends it, so the scrub never meets it.
export async function writeKeyPair<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  sealed: Omit<SecretPayload, 'value'> & { readonly signingKey: string },
  ref: string,
): Promise<void> {
  await tx.append({
    kind: context.kind,
    subject: tx.newSubject(context.subjectType),
    clear: { secret: { ref, version: 1, change: 'created' } },
    payload: {
      signingKey: sealed.signingKey,
      label: sealed.label,
      ...(sealed.shortID === null ? {} : { shortID: sealed.shortID }),
    },
  });
}

export interface SecretLockRequest {
  readonly ref: string;
  readonly lockID: string;
  readonly locked: LockedValue;
}

// Puts a sealed value in place of the present one, which the log forgets in the same write.
export async function writeSecretLock<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  request: SecretLockRequest,
): Promise<SecretReplace> {
  const row = await readCurrentRow(tx, context.names, request.ref);

  if (row === undefined || row.change === 'withdrawn') {
    return { kind: 'missing' };
  }

  const opened = await tx.readPayload(row.event_id);

  const before = findSecretPayload(context.kind, opened);
  const version = row.version + 1;

  await writeLockedVersion(
    tx,
    context,
    {
      locked: request.locked,
      label: before?.label ?? null,
      shortID: before?.shortID ?? null,
    },
    { ref: request.ref, version, change: 'locked', lockID: request.lockID },
  );

  await tx.forget({ type: context.subjectType, id: row.subject_id });

  return { kind: 'applied', version };
}

export interface SecretReplaceRequest {
  readonly ref: string;
  readonly value: string;
  readonly base: number;

  // What becomes of the value replaced. A sign-in that nixie renews by itself drops it, which counts
  // as no forget.
  readonly old: 'forgotten' | 'dropped';

  // replaced when left out
  readonly change?: 'replaced' | 'unlocked';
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

  const before = findSecretPayload(context.kind, opened);
  const version = row.version + 1;

  await writeSecretVersion(
    tx,
    context,
    {
      value: request.value,
      label: before?.label ?? null,
      shortID: before?.shortID ?? null,
    },
    {
      ref: request.ref,
      version,
      change: request.change ?? 'replaced',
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

  const sealed = findSecretPayload(context.kind, opened);
  const value = sealed?.value ?? null;
  const version = row.version + 1;
  const withdrawn = { type: context.subjectType, id: row.subject_id };

  // Nobody can send it, so nothing of the value stays for a last use.
  if (row.lock_id !== null || (sealed !== null && sealed.signingKey !== null)) {
    await writeLockedVersion(
      tx,
      context,
      { locked: null, label: sealed?.label ?? null, shortID: sealed?.shortID ?? null },
      { ref, version, change: 'withdrawn' },
    );

    await tx.forget(withdrawn);

    return { kind: 'applied', version };
  }

  if (sealed === null || value === null) {
    return { kind: 'missing' };
  }

  await writeSecretVersion(
    tx,
    context,
    { value, label: sealed.label, shortID: sealed.shortID },
    {
      ref,
      version,
      change: 'withdrawn',
      isUnsure: row.is_unsure === 1,
    },
  );

  await tx.forget({ type: context.subjectType, id: row.subject_id });

  return { kind: 'applied', version };
}
