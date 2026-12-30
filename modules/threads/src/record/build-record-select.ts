import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { ThreadsScope } from '../types.ts';
import type { Speaker } from './types.ts';

export interface RecordFilter {
  readonly threadID: string | readonly string[];
  readonly include: readonly Speaker[];

  // The types that hold words.
  readonly types: readonly string[];
  readonly fromMs?: number;
  readonly toMs?: number;
}

// The words that reached the thread and that it said, with its dates and speakers, and no columns
// chosen yet. A message
// whose type holds facts in place of words is left out.
export function buildRecordSelect(tx: ReadTx<ThreadsScope>, filter: RecordFilter) {
  let select = tx.db
    .selectFrom('threads_messages')
    .where('type', 'in', filter.types)
    .where('state', 'in', ['unread', 'taken', 'shown'])
    .where((eb) =>
      eb.or(
        filter.include.map((who) => {
          if (who === 'user') {
            return eb('from_kind', 'in', ['user', 'heard']);
          }

          return who === 'assistant'
            ? eb('from_kind', '=', 'self')
            : eb('from_kind', 'in', ['actor', 'thread', 'feature']);
        }),
      ),
    );

  const threadID = filter.threadID;

  select =
    typeof threadID === 'string'
      ? select.where('thread_id', '=', threadID)
      : select.where((eb) =>
          eb(
            sql`${eb.ref('thread_id')} in (select value from json_each(${JSON.stringify(threadID)}))`,
            '=',
            1,
          ),
        );

  if (filter.fromMs !== undefined) {
    select = select.where('at_ms', '>=', filter.fromMs);
  }

  if (filter.toMs !== undefined) {
    select = select.where('at_ms', '<', filter.toMs);
  }

  return select;
}
