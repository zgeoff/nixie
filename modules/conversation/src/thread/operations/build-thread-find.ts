import { done } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { readCaller } from '../read-caller.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { readThreadSummary } from '../read-thread-summary.ts';
import { findInput } from '../schema/find-input.ts';
import type { FindInput } from '../schema/find-input.ts';
import { findOutput } from '../schema/find-output.ts';
import type { FindOutput } from '../schema/find-output.ts';
import type { ThreadSummary } from '../schema/summary-schema.ts';
import type { Caller, ThreadParts, ThreadRow } from '../types.ts';

const DESCRIPTION = [
  'Lists the threads you may see, newest change first, each with its threadID, subject, state and any final reply.',
  'Search by subject with query, or leave it out to list them all.',
].join(' ');

export function buildThreadFind(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_find',
    input: findInput,
    output: findOutput,
    content: ['query'],
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'List threads', fields: [] }),
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      // A blind review gets no list, so it learns of no other work.
      const isListed = caller.kind === 'user' || (caller.kind === 'inbox' && !caller.inbox.isBlind);

      if (!isListed) {
        return done<FindOutput>({ items: [], next: null });
      }

      const found = await readFound(tx, parts, caller, asked);

      return done(found);
    },
  });
}

const PAGE = 20;
const BATCH = 50;

async function readFound(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  asked: FindInput,
): Promise<FindOutput> {
  const items: ThreadSummary[] = [];
  const query = (asked.query ?? '').trim().toLocaleLowerCase();
  let before = asked.cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(asked.cursor);

  if (!Number.isSafeInteger(before)) {
    return { items: [], next: null };
  }

  for (;;) {
    const rows = await readThreadRows(tx, asked.originThreadID, before);

    for (const row of rows) {
      const summary = await readListed(tx, parts, caller, row);

      if (summary !== null && summary.subject.toLocaleLowerCase().includes(query)) {
        // One more than a page shows that another follows.
        if (items.length === PAGE) {
          return { items, next: String(before) };
        }

        items.push(summary);
      }

      before = row.changed_seq;
    }

    if (rows.length < BATCH) {
      return { items, next: null };
    }
  }
}

function readThreadRows(
  tx: ReadTx<ChatScope>,
  originThreadID: string | undefined,
  before: number,
): Promise<readonly ThreadRow[]> {
  let select = tx.db
    .selectFrom('conversation_threads')
    .selectAll()
    .where('changed_seq', '<', before);

  if (originThreadID === CONVERSATION_THREAD_ID) {
    select = select.where('creator_inbox_id', '=', originThreadID);
  } else if (originThreadID !== undefined) {
    select = select.where('creator_inbox_id', 'in', (eb) =>
      eb
        .selectFrom('conversation_inboxes')
        .select('inbox_id')
        .where('conversation_inboxes.thread_id', '=', originThreadID),
    );
  }

  return select.orderBy('changed_seq', 'desc').limit(BATCH).execute();
}

async function readListed(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  caller: Caller,
  row: ThreadRow,
): Promise<ThreadSummary | null> {
  const access = await readThreadAccess(tx, caller, row.thread_id);

  return access.isReadable ? readThreadSummary(tx, parts, caller, row) : null;
}
