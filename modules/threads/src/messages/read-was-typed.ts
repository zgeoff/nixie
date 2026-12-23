import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { TEXT_TYPE, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { parseTextValue } from '../record/parse-text-value.ts';
import type { AnyMessageType, ThreadsScope } from '../types.ts';
import { collectTypedParts } from './collect-typed-parts.ts';

export interface TypedQuery {
  readonly action: Pick<ActionOrigin, 'cause'>;
  readonly text: string;
}

// How many of the user's newest messages on a thread are looked at, with what was heard among them.
const TYPED_WINDOW = 50;

// Whether the user typed the whole text in one part of one of their newest messages on the action's last
// thread. Words that were pasted, forgotten or only heard never count.
export async function readWasTyped(
  tx: ReadTx<ThreadsScope>,
  query: TypedQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<boolean> {
  const text = query.text;
  const thread = query.action.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  if (thread === undefined || text === '') {
    return false;
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['event_id', 'from_kind', 'type'])
    .where('thread_id', '=', thread.id)
    .where('from_kind', 'in', ['user', 'heard'])
    .orderBy('seq', 'desc')
    .limit(TYPED_WINDOW)
    .execute();

  // A feature may post the user's words under a type of its own.
  const typed = rows.filter(
    (row) =>
      row.from_kind === 'user' &&
      (row.type === TEXT_TYPE || types.get(row.type)?.hasWords === true),
  );

  const payloads = await tx.readPayloads(typed.map((row) => row.event_id));

  return typed.some((row) => {
    const said = parseTextValue(row, payloads.get(row.event_id));

    return said !== null && collectTypedParts(said).some((part) => part.includes(text));
  });
}
