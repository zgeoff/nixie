import type { ActionID } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import { openLockedValue } from './cipher/open-locked-value.ts';
import type { TapKeys } from './create-tap-keys.ts';
import { readRefsToOpen } from './read-refs-to-open.ts';
import { readTapKey } from './read-tap-key.ts';
import type { LockOptions, LocksReadTx, Stored } from './types.ts';

interface OpenedByKey {
  readonly lockID: string;
  readonly values: ReadonlyMap<string, string>;
}

interface OpeningPlan {
  readonly keys: Pick<TapKeys, 'findKey'>;
  readonly options: LockOptions | null;
  readonly stored: Pick<Stored, 'listLocked'>;
}

// The values of these locked secrets, or null when the action holds no key for their one lock.
export async function readOpenedValues(
  tx: LocksReadTx,
  plan: OpeningPlan,
  actionID: ActionID,
  refs: readonly string[],
): Promise<OpenedByKey | null> {
  const isNamed = await readIsNamed(tx, plan.options, actionID, refs);

  // A tap opens a whole lock, and you approved only what the action names of it.
  if (!isNamed) {
    throw new SecretRefusedError('this action does not say that it opens that secret');
  }

  const wanted = await plan.stored.listLocked(tx, { refs });

  const [lockID, ...others] = new Set(wanted.map((secret) => secret.lockID));

  if (lockID === undefined || wanted.length !== new Set(refs).size) {
    throw new SecretRefusedError('that secret is not locked any more, so try again');
  }

  if (others.length > 0) {
    throw new SecretRefusedError('one tap opens one lock, and these secrets are under two');
  }

  const key = await readTapKey(tx, { ...plan, reader: 'attempt' }, actionID, lockID);

  if (key === null) {
    return null;
  }

  const values = new Map<string, string>();

  for (const secret of wanted) {
    const value = secret.locked === null ? null : openLockedValue(key, secret.locked);

    if (value === null) {
      throw new SecretRefusedError('nixie can’t read what is locked there', { why: 'missing' });
    }

    values.set(secret.ref, value);
  }

  return { lockID, values };
}

async function readIsNamed(
  tx: LocksReadTx,
  options: LockOptions | null,
  actionID: ActionID,
  refs: readonly string[],
): Promise<boolean> {
  const action = options === null ? null : await options.readAskedAction(tx.wired, { actionID });

  if (options === null || action === null) {
    return false;
  }

  const named = await readRefsToOpen(tx, options, action);

  return refs.every((ref) => named.includes(ref));
}
