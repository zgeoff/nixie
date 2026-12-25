import type { ReadTx } from '@heynixie/kernel';
import type { CodingParts, CodingScope, SessionRow } from '../types.ts';

export interface Rounds {
  // How many wakes in a row came after the thread wrote to the session, the next one included.
  readonly count: number;

  // The newest message that woke the thread and that no session sent.
  readonly messageID: string | null;
}

// Counts the wake that is about to go out. A turn that you, a time or another event started begins the
// count again, and a wake adds to it only when the thread wrote to the session since the last one.
export async function readRounds(
  tx: ReadTx<CodingScope>,
  parts: Pick<CodingParts, 'readRecord'>,
  session: Pick<SessionRow, 'session_id'>,
  threadID: string,
): Promise<Rounds> {
  const messageID = await readLastWaker(tx, parts, threadID);

  const row = await tx.db
    .selectFrom('coding_rounds')
    .selectAll()
    .where('session_id', '=', session.session_id)
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  const before = row === undefined || row.message_id !== messageID ? 0 : row.rounds;

  return { count: before + (row?.has_written ?? 0), messageID };
}

const PAGE_LENGTH = 50;

async function readLastWaker(
  tx: ReadTx<CodingScope>,
  parts: Pick<CodingParts, 'readRecord'>,
  threadID: string,
): Promise<string | null> {
  let before: string | null = null;

  for (;;) {
    const page = await parts.readRecord(tx.wired, threadID, {
      limit: PAGE_LENGTH,
      ...(before === null ? { isNewest: true } : { before }),
    });

    const waker = page.findLast(
      (message) => message.wakesAtMs !== null && message.sender !== 'coding',
    );

    const [first] = page;

    if (waker !== undefined || first === undefined || page.length < PAGE_LENGTH) {
      return waker?.id ?? null;
    }

    before = first.id;
  }
}
