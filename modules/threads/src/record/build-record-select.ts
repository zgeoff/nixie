import type { ReadTx } from '@heynixie/kernel';
import { TEXT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';
import type { Speaker } from './types.ts';

export interface RecordFilter {
  readonly threadID: string;
  readonly include: readonly Speaker[];
  readonly fromMs?: number;
  readonly toMs?: number;
}

// The words that reached the thread and that it said, with its dates and speakers, and no columns
// chosen yet. A typed message
// holds facts in place of words, so the record leaves it out.
export function buildRecordSelect(tx: ReadTx<ThreadsScope>, filter: RecordFilter) {
  let select = tx.db
    .selectFrom('threads_messages')
    .where('thread_id', '=', filter.threadID)
    .where('type', '=', TEXT_TYPE)
    .where('state', 'in', ['unread', 'taken', 'shown'])
    .where((eb) =>
      eb.or(
        filter.include.map((who) => {
          if (who === 'user') {
            return eb('from_kind', '=', 'user');
          }

          return who === 'assistant'
            ? eb('from_kind', '=', 'self')
            : eb('from_kind', 'in', ['actor', 'thread', 'feature']);
        }),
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
