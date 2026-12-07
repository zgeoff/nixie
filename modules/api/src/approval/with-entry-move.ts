import { toErrorFields } from '@heynixie/logger';
import type { Transaction } from 'kysely';
import type { APIContext } from '../types';

// Moves the vault entry that the answer's tap opened for the action, in the answer's transaction
export type EntryMove = (tx: Transaction<unknown>, actionID: string) => Promise<void>;

// Runs an answer that may move a vault entry onto the lock key pair in its own transaction. Only an
// entry that moves takes a PRF output, so only such an answer reserves a key first. A settle that
// fails is logged, because the answer has committed or rolled back by then.
export async function withEntryMove<Result>(
  context: Pick<APIContext, 'readVaultLock' | 'logger'>,
  prf: unknown,
  run: (move: EntryMove) => Promise<Result>,
): Promise<Result> {
  const reader = prf === undefined ? null : (context.readVaultLock?.() ?? null);

  if (reader === null) {
    return run(() => Promise.resolve());
  }

  const keyID = await reader.writeKeyReservation();

  try {
    return await run((tx, actionID) => reader.writeMove(tx, actionID, keyID));
  } finally {
    await reader.settleKeyReservation(keyID).catch((error: unknown) => {
      context.logger?.('approval.entry_move_unsettled', toErrorFields(error), 'error');
    });
  }
}
