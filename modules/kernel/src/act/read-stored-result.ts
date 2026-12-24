import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_SETTLED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';
import type { ActDeps, StoredResult } from './types.ts';

// The result the log holds for an action, or null for one that is forgotten, expired, damaged or was
// never kept, which reads as failed in nixie's own words.
export async function readStoredResult(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<StoredResult | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('settled_event_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined || row.settled_event_id === null) {
    return null;
  }

  const read = await deps.context.log.readPayload(ktx.tx, row.settled_event_id);

  const stored =
    read.kind === 'present'
      ? parseOrNull(() => parseActionPayload(ACTION_SETTLED, read.payload))
      : null;

  return stored !== null && 'result' in stored
    ? { result: stored.result, opened: stored.opened ?? null }
    : null;
}
