import type { WriteTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { LOOP_KINDS } from '../constants.ts';
import { appendLoopEvent } from '../turn/append-loop-event.ts';
import type { LoopScope } from '../types.ts';

// A namespace and a token, such as clock:1767225600000: the key sits in the clear, which a forget
// keeps, so it may hold no words.
const WAKE_KEY = /^[a-z][a-z0-9-]{0,31}:[A-Za-z0-9_.-]{1,64}$|^[A-Za-z0-9_.-]{1,64}$/u;

interface WakeItem {
  readonly threadID: string;

  // Names the wake, such as the idle period it ends.
  readonly key: string;
  readonly text: string;
}

// Queues a wake that opens the thread's next turn. A repeat of the key adds nothing, so a trigger
// that checks again before the wake is read wakes the thread once. Returns whether it queued one.
export async function writeNewWake(tx: WriteTx<LoopScope>, item: WakeItem): Promise<boolean> {
  if (!WAKE_KEY.test(item.key)) {
    throw new TypeError(
      `a wake key is a token or <namespace>:<token>, such as clock:1767225600000 (this one has ${String(item.key.length)} characters)`,
    );
  }

  const known = await tx.db
    .selectFrom('agent_records')
    .select('event_id')
    .where('thread_id', '=', item.threadID)
    .where('kind', '=', LOOP_KINDS.wake)
    .where(sql`json_extract(clear_json, '$.key')`, '=', item.key)
    .executeTakeFirst();

  if (known !== undefined) {
    return false;
  }

  await appendLoopEvent(tx, item.threadID, LOOP_KINDS.wake, {
    clear: { key: item.key },
    copies: [],
    payload: { text: item.text },
  });

  return true;
}
