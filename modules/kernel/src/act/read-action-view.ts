import { parseStored } from '@heynixie/events';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import {
  ACTION_SETTLED,
  ACTION_SETTLED_CLEAR,
  ACTION_STARTED,
  ACTION_STARTED_CLEAR,
} from './constants.ts';
import { readActionInput } from './read-action-input.ts';
import { readActionResult } from './read-action-result.ts';
import type { ActDeps, ActionView } from './types.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// What the kernel knows of one action: who asked, why, with what input, and where it stands. A
// forgotten input reads as erased.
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

  const id = toTagged<ActionID>(row.action_id);

  const envelope = await deps.context.log.readEnvelope(ktx.tx, row.started_event_id);

  invariant(envelope !== null, 'an action keeps the envelope of its start');

  const read = await readActionInput(deps.context.log, ktx.tx, {
    startedEventID: row.started_event_id,
    editedEventID: row.input_event_id,
  });

  const reachEventID = row.reach_event_id;

  const settled =
    reachEventID === null ? null : await deps.context.log.readEnvelope(ktx.tx, reachEventID);

  const result = row.settled_event_id === null ? null : await readActionResult(deps, ktx, id);

  return {
    id,
    shortID: row.short_id,
    operation: row.operation,
    actor: read.actor ?? { id: row.actor_id, label: row.actor_id },
    cause: SUBJECTS.parse(JSON.parse(row.cause)),
    once: row.once_key,
    onlyUses: parseStored(ACTION_STARTED, ACTION_STARTED_CLEAR, envelope.clear).onlyUses ?? [],
    reach:
      settled === null
        ? []
        : (parseStored(ACTION_SETTLED, ACTION_SETTLED_CLEAR, settled.clear).reach ?? []),
    askedAtMs: row.asked_at_ms,
    startedSeq: envelope.seq,
    input: read.input,
    state: row.state,
    value: result !== null && 'value' in result ? result.value : null,
  };
}
