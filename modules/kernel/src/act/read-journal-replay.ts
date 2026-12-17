import { toTagged } from '@zgeoff/std';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ActionResult, JournalKey } from '../types.ts';
import { readActionResult } from './read-action-result.ts';
import type { ActDeps } from './types.ts';

// A journal key names one action for good. Replaying it returns that action as it stands now, with
// the same input; other input under the key is diverged, and a read the owner has since forgotten
// stops the replay rather than read again.
export async function readJournalReplay(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  key: JournalKey,
  inputDigest: string,
): Promise<ActionResult | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['action_id', 'input_digest', 'settled_event_id'])
    .where('tool_use_id', '=', key.toolUseID)
    .where('journal_operation', '=', key.operation)
    .where('journal_count', '=', key.count)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const actionID = toTagged<ActionID>(row.action_id);

  if (row.input_digest !== inputDigest) {
    return { kind: 'diverged', key };
  }

  if (row.settled_event_id === null) {
    return {
      kind: 'failed',
      actionID,
      reason: 'the call this step made is still running; run the script again once it ends',
    };
  }

  const reads = await ktx.db
    .selectFrom('kernel_action_reads')
    .select(['subject_type', 'subject_id'])
    .where('action_id', '=', row.action_id)
    .execute();

  for (const read of reads) {
    const erased = await deps.context.log.readIsErased(ktx.tx, {
      type: read.subject_type,
      id: read.subject_id,
    });

    if (erased) {
      return {
        kind: 'failed',
        actionID,
        reason: 'a record this step read has since been forgotten, so the script stops here',
      };
    }
  }

  return readActionResult(deps, ktx, actionID);
}
