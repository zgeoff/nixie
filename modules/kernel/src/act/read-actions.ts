import { toTagged } from '@zgeoff/std';
import { sql } from 'kysely';
import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { readActionInput } from './read-action-input.ts';
import type { ActionsRequest, OwnAction, ReadActions } from './types.ts';

// The newest actions of one operation first, at most the limit, each with what its record holds,
// and the subjects each one with an input drew on. Two actions asked in one millisecond keep the
// order they started in.
export async function readActions(
  log: EventLog,
  ktx: KernelReadTx,
  request: ActionsRequest,
): Promise<ReadActions> {
  const rows = await ktx.db
    .selectFrom('kernel_actions')
    .select([
      'action_id',
      'short_id',
      'actor_id',
      'asked_at_ms',
      'state',
      'started_event_id',
      'input_event_id',
    ])
    .where('operation', '=', request.operation)
    .orderBy('asked_at_ms', 'desc')
    .orderBy(sql`rowid`, 'desc')
    .limit(request.limit)
    .execute();

  const actions: OwnAction[] = [];

  for (const row of rows) {
    const read = await readActionInput(log, ktx.tx, {
      startedEventID: row.started_event_id,
      editedEventID: row.input_event_id,
    });

    actions.push({
      id: toTagged<ActionID>(row.action_id),
      shortID: row.short_id,
      actorID: row.actor_id,
      askedAtMs: row.asked_at_ms,
      state: row.state,
      input: read.input,
    });
  }

  const withInput = actions
    .filter((action) => action.input.kind === 'present')
    .map((action) => action.id);

  const drawnOn =
    withInput.length === 0
      ? []
      : await ktx.db
          .selectFrom('kernel_action_sources')
          .select(['subject_type as type', 'subject_id as id'])
          .where('action_id', 'in', withInput)
          .execute();

  return { actions, drawnOn };
}
