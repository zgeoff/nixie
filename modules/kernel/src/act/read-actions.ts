import { toTagged } from '@zgeoff/std';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import type { EventLog } from '../core-tier/types.ts';
import type { KernelReadTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { pickActionInput } from './read-action-input.ts';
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

  if (rows.length === 0) {
    return { actions: [], drawnOn: [] };
  }

  const payloads = await log.readPayloads(ktx.tx, [
    ...rows.map((row) => row.started_event_id),
    ...rows.flatMap((row) => (row.input_event_id === null ? [] : [row.input_event_id])),
  ]);

  const questions = await readLatestQuestions(
    ktx,
    rows.map((row) => row.action_id),
  );

  const actions = rows.map((row): OwnAction => {
    const started = payloads.get(row.started_event_id);
    const edited = row.input_event_id === null ? null : payloads.get(row.input_event_id);

    invariant(started !== undefined && edited !== undefined, 'a batch holds each ID it was given');

    return {
      id: toTagged<ActionID>(row.action_id),
      shortID: row.short_id,
      questionShortID: questions.get(row.action_id)?.shortID ?? null,
      deadlineMs: questions.get(row.action_id)?.deadlineMs ?? null,
      actorID: row.actor_id,
      askedAtMs: row.asked_at_ms,
      state: row.state,
      input: pickActionInput(started, edited).input,
    };
  });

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

interface LatestQuestion {
  readonly shortID: string;
  readonly deadlineMs: number | null;
}

// The latest question each action raised.
async function readLatestQuestions(
  ktx: KernelReadTx,
  actionIDs: readonly string[],
): Promise<ReadonlyMap<string, LatestQuestion>> {
  const raised = await ktx.db
    .selectFrom('kernel_questions')
    .select(['action_id', 'short_id', 'deadline_ms'])
    .where('action_id', 'in', actionIDs)
    .orderBy('raised_at_ms', 'asc')
    .orderBy(sql`rowid`, 'asc')
    .execute();

  return new Map(
    raised.map((row) => [row.action_id, { shortID: row.short_id, deadlineMs: row.deadline_ms }]),
  );
}
