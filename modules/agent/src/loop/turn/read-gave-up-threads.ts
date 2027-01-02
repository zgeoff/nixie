import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { LoopScope } from '../types.ts';

// The threads whose latest turn gave up, with no answer, newer turn or fresh start since. The query
// names the kind and the outcome in its own text, so it reads the index of failed ends alone.
export async function readGaveUpThreads(
  tx: Pick<ReadTx<LoopScope>, 'db'>,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('agent_records as ended')
    .select('ended.thread_id')
    .where('ended.kind', '=', sql.lit('agent.turn-ended'))
    .where(sql`json_extract(ended.clear_json, '$.outcome')`, '=', sql.lit('failed'))
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('agent_records as later')
            .select('later.seq')
            .whereRef('later.thread_id', '=', 'ended.thread_id')
            .whereRef('later.seq', '>', 'ended.seq')
            .where((later) =>
              later.or([
                later('later.kind', 'in', ['agent.input', 'agent.message', 'agent.turn-ended']),
                later.and([
                  later('later.kind', '=', 'agent.cleared'),
                  later(sql`json_extract(later.clear_json, '$.reason')`, '=', 'fresh'),
                ]),
              ]),
            ),
        ),
      ),
    )
    .orderBy('ended.seq')
    .execute();

  return rows.map((row) => row.thread_id);
}
