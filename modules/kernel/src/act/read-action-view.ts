import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ActionView, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { ACTION_STARTED_CLEAR } from './constants.ts';
import { readActionResult } from './read-action-result.ts';
import type { ActDeps } from './types.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

const STARTED_PAYLOAD = z.object({
  input: z.unknown(),
  actor: z.object({ id: z.string(), label: z.string() }),
});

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

  const read = await deps.context.log.readPayload(ktx.tx, row.started_event_id);

  const started = read.kind === 'present' ? STARTED_PAYLOAD.parse(read.payload) : null;

  const input =
    read.kind === 'damaged'
      ? { kind: 'damaged' as const, detail: read.detail }
      : await readRanInput(deps, ktx, row.input_event_id, started);

  const result = row.settled_event_id === null ? null : await readActionResult(deps, ktx, id);

  return {
    id,
    shortID: row.short_id,
    operation: row.operation,
    once: row.tool_use_id,
    actor: started?.actor ?? { id: row.actor_id, label: row.actor_id },
    cause: SUBJECTS.parse(JSON.parse(row.cause)),
    onlyUses: ACTION_STARTED_CLEAR.parse(envelope.clear).onlyUses ?? [],
    askedAtMs: row.asked_at_ms,
    startedSeq: envelope.seq,
    input,
    state: row.state,
    value: result !== null && 'value' in result ? result.value : null,
  };
}

const EDITED_PAYLOAD = z.object({ input: z.unknown() });

// The input the action ran with: an approval's edit when there was one, else the asked input.
async function readRanInput(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  editedEventID: string | null,
  started: z.infer<typeof STARTED_PAYLOAD> | null,
): Promise<ActionView['input']> {
  if (started === null) {
    return { kind: 'erased' };
  }

  if (editedEventID === null) {
    return { kind: 'present', value: started.input };
  }

  const read = await deps.context.log.readPayload(ktx.tx, editedEventID);

  if (read.kind === 'damaged') {
    return { kind: 'damaged', detail: read.detail };
  }

  if (read.kind !== 'present') {
    return { kind: 'erased' };
  }

  return { kind: 'present', value: EDITED_PAYLOAD.parse(read.payload).input };
}
