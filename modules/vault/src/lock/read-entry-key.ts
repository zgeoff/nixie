import { SecretRefusedError } from '@heynixie/secrets';
import type { KeyHolder } from '@heynixie/secrets';
import type { TapKeys } from './create-tap-keys.ts';
import { readRefsToOpen } from './read-refs-to-open.ts';
import { readTapKey } from './read-tap-key.ts';
import type { LockOptions, LocksReadTx } from './types.ts';

interface KeyPlan {
  readonly keys: Pick<TapKeys, 'findKey'>;
  readonly options: LockOptions;
}

type KeyRequest = Parameters<KeyHolder['readKey']>[1];

// The key of the lock that seals these secrets, when a tap brought it for this action, or null.
export async function readEntryKey(
  tx: LocksReadTx,
  plan: KeyPlan,
  asked: KeyRequest,
): Promise<Uint8Array | null> {
  // A tap opens a whole lock, and you approved only what the action names of it. An action that opens
  // a secret as it applies has the secret in its input.
  if (asked.reader === 'attempt' && !(await readIsNamed(tx, plan.options, asked))) {
    throw new SecretRefusedError('this action does not say that it opens that secret');
  }

  return readTapKey(tx, { ...plan, reader: asked.reader }, asked.actionID, asked.keyID);
}

type NamedRequest = Pick<KeyRequest, 'actionID' | 'refs'>;

async function readIsNamed(
  tx: LocksReadTx,
  options: LockOptions,
  asked: NamedRequest,
): Promise<boolean> {
  const action = await options.readAskedAction(tx.wired, { actionID: asked.actionID });

  if (action === null) {
    return false;
  }

  const named = await readRefsToOpen(tx, options, action);

  return asked.refs.every((ref) => named.includes(ref));
}
