import type { ActionID } from '@heynixie/kernel';
import type { TapKeys } from './create-tap-keys.ts';
import { readIsHeldBack } from './read-is-held-back.ts';
import type { LockOptions, LocksReadTx } from './types.ts';

interface HeldKeys {
  readonly keys: Pick<TapKeys, 'findKey'>;
  readonly options: Pick<LockOptions, 'isPasskeyLive' | 'readActionWork'>;

  // The work that asks for the key: the action's own apply, or an attempt of its send, which waits in
  // each hold.
  readonly reader: 'apply' | 'attempt';
}

// The key that this action's tap brought for the lock, or null for none. A passkey that has ended, a
// stop, and a pause of the work since the tap each take the key away. A hold on all of nixie leaves
// it to what you do right now.
export async function readTapKey(
  tx: LocksReadTx,
  held: HeldKeys,
  actionID: ActionID,
  lockID: string,
): Promise<Uint8Array | null> {
  const entry = held.keys.findKey(actionID, lockID);

  if (entry === null) {
    return null;
  }

  // A passkey's copy goes in the write that ends it.
  const copy = await tx.db
    .selectFrom('vault_lock_copies')
    .select('passkey_id')
    .where('passkey_id', '=', entry.passkeyID)
    .executeTakeFirst();

  const isLive = await held.options.isPasskeyLive(tx.wired, entry.passkeyID);

  if (copy === undefined || !isLive) {
    return null;
  }

  const isHeldBack = await readIsHeldBack(tx, held.options, actionID, {
    heldAtMs: entry.heldAtMs,
    isYoursNow: held.reader === 'apply' && entry.isOfOpenCall,
  });

  if (isHeldBack) {
    return null;
  }

  const now = held.keys.findKey(actionID, lockID);

  // Its time may have run out during the reads.
  if (now === null) {
    return null;
  }

  // Another tap may have brought a newer key, whose passkey and time nothing above checked.
  return now.passkeyID === entry.passkeyID && now.heldAtMs === entry.heldAtMs
    ? now.key
    : readTapKey(tx, held, actionID, lockID);
}
