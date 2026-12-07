import { toErrorFields } from '@heynixie/logger';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import type { APIContext } from '../types';

// Moves the vault entry that the answer's tap opened for the action, in the answer's transaction
export type EntryMove = (tx: Transaction<unknown>, actionID: string) => Promise<void>;

export interface EntryMoveRequest {
  // the PRF output that the answer brought, or undefined
  readonly prf: unknown;

  // what an earlier call stored under the answer's client action ID, or null
  readonly readStored: () => Promise<unknown>;
}

// Runs an answer that may move a vault entry onto the lock key pair in its own transaction. Only a
// first answer with a PRF output can move one, so only it reserves a key, and a replay of a stored
// answer never fails on a reservation. A settle that fails is logged: the answer is over by then.
export async function withEntryMove<Result>(
  context: Pick<APIContext, 'readVaultLock' | 'logger'>,
  request: EntryMoveRequest,
  run: (move: EntryMove) => Promise<Result>,
): Promise<Result> {
  const reader = request.prf === undefined ? null : (context.readVaultLock?.() ?? null);

  if (reader === null) {
    return run(() => Promise.resolve());
  }

  if ((await request.readStored()) !== null) {
    return run(() => {
      invariant(false, 'a replay of a stored answer opens no entry');
    });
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
