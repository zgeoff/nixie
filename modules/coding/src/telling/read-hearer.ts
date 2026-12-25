import type { ReadTx } from '@heynixie/kernel';
import type { CodingParts, CodingScope, HistoryRow, SessionRow } from '../types.ts';

export type Hearer =
  | { readonly kind: 'thread'; readonly threadID: string }

  // The message that this answers isn't recorded yet, so nixie can't tell who asked.
  | { readonly kind: 'not-yet' }
  | { readonly kind: 'nobody' };

// The open thread that hears what a session did: whoever asked, for an answer, and otherwise the one
// that started or joined it. A thread that has ended passes it to the one that started that thread.
export async function readHearer(
  tx: ReadTx<CodingScope>,
  parts: Pick<CodingParts, 'threads'>,
  session: Pick<SessionRow, 'session_id' | 'thread_id'>,
  row: Pick<HistoryRow, 'message_ref'>,
): Promise<Hearer> {
  if (row.message_ref === null) {
    return readOpenThread(tx, parts, session.thread_id);
  }

  const questions = await tx.db
    .selectFrom('coding_questions')
    .select(['thread_id', 'message_ref'])
    .where('session_id', '=', session.session_id)
    .execute();

  const asked = questions.find((question) => question.message_ref === row.message_ref);

  if (asked === undefined) {
    return questions.some((question) => question.message_ref === null)
      ? { kind: 'not-yet' }
      : { kind: 'nobody' };
  }

  return readOpenThread(tx, parts, asked.thread_id ?? session.thread_id);
}

async function readOpenThread(
  tx: ReadTx<CodingScope>,
  parts: Pick<CodingParts, 'threads'>,
  first: string | null,
): Promise<Hearer> {
  const seen = new Set<string>();

  let threadID = first;

  while (threadID !== null && !seen.has(threadID)) {
    seen.add(threadID);

    const thread = await parts.threads.readThread(tx.wired, threadID);

    if (thread?.state === 'open') {
      return { kind: 'thread', threadID };
    }

    threadID = thread?.startedBy ?? null;
  }

  return { kind: 'nobody' };
}
