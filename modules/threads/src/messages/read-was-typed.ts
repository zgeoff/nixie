import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { TEXT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { parseTextValue } from '../record/parse-text-value.ts';
import type { ThreadsScope } from '../types.ts';
import { collectTypedParts } from './collect-typed-parts.ts';

// How many of the user's newest messages on a thread count as typed.
const TYPED_WINDOW = 50;

// Whether the user typed the whole text in one part of one of their newest messages on the action's last
// thread. Words that were pasted, forgotten or only heard never count.
export async function readWasTyped(
  tx: ReadTx<ThreadsScope>,
  action: Pick<ActionOrigin, 'cause'>,
  text: string,
): Promise<boolean> {
  const thread = action.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  if (thread === undefined || text === '') {
    return false;
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['event_id', 'from_kind', 'type'])
    .where('thread_id', '=', thread.id)
    .where('from_kind', '=', 'user')
    .where('type', '=', TEXT_TYPE)
    .orderBy('seq', 'desc')
    .limit(TYPED_WINDOW)
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.some((row) => {
    const said = parseTextValue(row, payloads.get(row.event_id));

    return said !== null && collectTypedParts(said).some((part) => part.includes(text));
  });
}
