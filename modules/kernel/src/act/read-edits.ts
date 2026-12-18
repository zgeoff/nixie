import { z } from 'zod';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID, Edit } from '../types.ts';
import type { ActDeps } from './types.ts';

const pathPart = z.union([z.string(), z.number()]);
const edit = z.object({ path: z.array(pathPart), value: z.json() });
const EDITS = z.object({ edits: z.array(edit) });

// What the user changed on the card before approving the action; empty when nothing was changed, or
// when a forget took the record of it.
export async function readEdits(
  deps: ActDeps,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<readonly Edit[]> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('input_event_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined || row.input_event_id === null) {
    return [];
  }

  const read = await deps.context.log.readPayload(ktx.tx, row.input_event_id);

  return read.kind === 'present' ? EDITS.parse(read.payload).edits : [];
}
