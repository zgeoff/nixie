import { expressionBuilder, sql } from 'kysely';
import { encodeWork } from '../../act/encode-work.ts';
import type { KernelTables } from '../../schema/kernel-tables.ts';
import type { ActionOrigin } from '../../types.ts';

// Restrict the query before listing, counting or opening results. An answer can return the
// result of the action it approved, even when the approver acted on their own behalf.
export function buildActionFilter(reader: ActionOrigin) {
  const actorID = reader.actor.id;
  const eb = expressionBuilder<KernelTables, 'kernel_actions'>();

  if (reader.work !== undefined) {
    const stopped = eb
      .selectFrom('kernel_action_causes as cause')
      .innerJoin('kernel_stopped_causes as stopped', (join) =>
        join
          .onRef('stopped.cause_type', '=', 'cause.subject_type')
          .onRef('stopped.cause_id', '=', 'cause.subject_id'),
      )
      .select('cause.action_id')
      .whereRef('cause.action_id', '=', 'kernel_actions.action_id');

    return eb.and([
      eb('actor_id', '=', actorID),
      eb('work', '=', encodeWork(reader.work, reader.onlyUses)),
      eb.not(eb.exists(stopped)),
    ]);
  }

  const privateAnswer = eb
    .selectFrom('kernel_action_sources as source')
    .innerJoin('kernel_actions as original', 'original.action_id', 'source.subject_id')
    .select('source.action_id')
    .whereRef('source.action_id', '=', 'kernel_actions.action_id')
    .where('source.subject_type', '=', 'kernel.action')
    .where('original.work', 'is not', null)
    .where(
      eb.not(
        eb.exists(
          sql`(select 1 from json_each(original.work, '$.audience') where value = ${actorID})`,
        ),
      ),
    );

  const canSeeSource = eb.not(eb.exists(privateAnswer));

  return eb.and([
    eb.or([
      eb('work', 'is', null),
      eb.exists(
        sql`(select 1 from json_each(kernel_actions.work, '$.audience') where value = ${actorID})`,
      ),
    ]),
    eb.or([eb('operation', '!=', 'kernel.answer'), eb('actor_id', '=', actorID), canSeeSource]),
  ]);
}
