import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';

// Whether the input the action runs with is gone. A damaged input isn't, and what an input holds is
// never parsed, so a record of any shape answers.
export async function readIsInputErased(
  log: EventLog,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<boolean> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select(['started_event_id', 'input_event_id'])
    .where('action_id', '=', actionID)
    .executeTakeFirstOrThrow();

  const eventIDs =
    row.input_event_id === null
      ? [row.started_event_id]
      : [row.started_event_id, row.input_event_id];

  const payloads = await log.readPayloads(ktx.tx, eventIDs);

  return [...payloads.values()].some((read) => read.kind === 'erased' || read.kind === 'missing');
}
