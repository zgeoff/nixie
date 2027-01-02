import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_SETTLED, ACTION_STARTED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';
import { readActionInput } from './read-action-input.ts';
import type { ActDeps, ActionView } from './types.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// What the kernel knows of one action: who asked, why, with what input, and what it may reach.
// A forgotten input reads as erased.
export async function readActionView(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<ActionView | null> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .selectAll()
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const envelope = await deps.context.log.readEnvelope(ktx.tx, row.started_event_id);

  invariant(envelope !== null, 'an action keeps the envelope of its start');

  const read = await readActionInput(deps.context.log, ktx.tx, {
    startedEventID: row.started_event_id,
    editedEventID: row.input_event_id,
  });

  const reachEventID = row.reach_event_id;

  const settled =
    reachEventID === null ? null : await deps.context.log.readEnvelope(ktx.tx, reachEventID);

  const clear = parseActionClear(ACTION_STARTED, envelope.clear);

  return {
    ...(clear.work === null ? {} : { work: clear.work }),
    operation: row.operation,
    actor: read.actor ?? { id: row.actor_id, label: row.actor_id },
    cause: SUBJECTS.parse(JSON.parse(row.cause)),
    onlyUses: clear.onlyUses ?? [],
    reach: settled === null ? [] : (parseActionClear(ACTION_SETTLED, settled.clear).reach ?? []),
    askedAtMs: row.asked_at_ms,
    startedSeq: envelope.seq,
    input: read.input,
  };
}
