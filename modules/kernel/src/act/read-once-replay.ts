import { toTagged } from '@zgeoff/std';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult, JournalKey } from '../types.ts';
import { readActionResult } from './read-action-result.ts';
import type { ActDeps } from './types.ts';

// What the one call under the key became, or null when none began. A call still under way, or cut off
// in its prepare, has begun and has no result. Other input under the key is diverged; a caller that
// only asks passes a null digest.
export async function readOnceReplay(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  key: JournalKey,
  inputDigest: string | null,
): Promise<ActionResult | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['action_id', 'operation', 'input_digest', 'settled_event_id'])
    .where('tool_use_id', '=', key.toolUseID)
    .where('journal_operation', '=', key.operation)
    .where('journal_count', '=', key.count)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  if (inputDigest !== null && row.input_digest !== inputDigest) {
    return { kind: 'diverged', key };
  }

  if (row.settled_event_id === null) {
    return { kind: 'stopped', hasBegun: true };
  }

  const actionID = toTagged<ActionID>(row.action_id);

  const result = await readActionResult(deps, ktx, actionID);

  const secrets = deps.context.operations.get(row.operation)?.operation.secret?.output ?? [];

  // The log holds only digests of a secret output, which would read as the real value.
  return result.kind === 'done' && secrets.length > 0
    ? { kind: 'failed', actionID, reason: 'this ran, and nixie keeps no copy of its secret result' }
    : result;
}
