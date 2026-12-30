import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { TEXT_TYPE } from '../constants.ts';
import { findAskingThread } from '../find-asking-thread.ts';
import { parseTextValue } from '../record/parse-text-value.ts';
import type { AnyMessageType, ThreadsScope } from '../types.ts';
import { collectTypedParts } from './collect-typed-parts.ts';
import { text as textType } from './own-types.ts';
import { pickPastedSpans } from './pick-pasted-spans.ts';
import { readMessagePayload } from './read-message-payload.ts';

export interface TypedQuery {
  readonly action: Pick<ActionOrigin, 'cause'>;
  readonly text: string;
}

// How many of the user's newest messages on a thread are looked at, with what was heard among them.
const TYPED_WINDOW = 50;

// Whether the user typed the whole text in one part of one of their newest messages on the thread
// that the action works for. Words that were pasted, forgotten or only heard never count.
export async function readWasTyped(
  tx: ReadTx<ThreadsScope>,
  query: TypedQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<boolean> {
  const text = query.text;
  const threadID = findAskingThread(query.action.cause);

  if (threadID === null || text === '') {
    return false;
  }

  const rows = await tx.db
    .selectFrom('threads_messages')
    .select(['event_id', 'from_kind', 'type', 'thread_id'])
    .where('thread_id', '=', threadID)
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

  for (const row of typed) {
    const opened = payloads.get(row.event_id);
    const hasReader = types.get(row.type)?.readValue !== undefined;
    const referenced = hasReader ? await readMessagePayload(tx.wired, row, opened, types) : null;

    const said = hasReader
      ? (textType.value.safeParse(referenced?.value).data ?? null)
      : parseTextValue(row, opened);

    if (said === null) {
      continue;
    }

    const pasted = pickPastedSpans(said.text, said.pasted ?? []);

    if (collectTypedParts({ ...said, pasted }).some((part) => part.includes(text))) {
      return true;
    }
  }

  return false;
}
