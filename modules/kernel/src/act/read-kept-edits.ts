import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, UserEdit } from '../types.ts';
import { ACTION_EDITED } from './constants.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';
import type { ActDeps } from './types.ts';

// What the user changed as they approved the action, words and all. None for an action approved as
// it was asked, or an edit that a forget erased. Each edit of an action with a private summary is
// private.
export async function readKeptEdits(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<readonly UserEdit[]> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['input_event_id', 'is_summary_private'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined || row.input_event_id === null) {
    return [];
  }

  const read = await deps.context.log.readPayload(ktx.tx, row.input_event_id);

  const edited =
    read.kind === 'present'
      ? parseOrNull(() => parseActionPayload(ACTION_EDITED, read.payload))
      : null;

  const edits = edited?.edits ?? [];

  return row.is_summary_private === 1
    ? edits.map((edit) => ({ ...edit, isPrivate: true as const }))
    : edits;
}
