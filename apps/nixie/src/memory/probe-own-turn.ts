import type { AgentService } from '@heynixie/agent';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { RecordQuery, RecordedMessage } from '@heynixie/threads';
import { isFromUser } from './is-from-user.ts';

export interface OwnTurnReads {
  readonly readRecord: (
    wired: WiredRead,
    threadID: string,
    query: RecordQuery,
  ) => Promise<readonly Pick<RecordedMessage, 'id' | 'seq' | 'from'>[]>;
  readonly readToolUses: AgentService['readToolUses'];
}

const PAGE = 50;

// Whether only the user's messages came in as the asking turn began. It reads the thread's record
// back to what the thread itself last said before the turn. One gap stays: somebody else's message
// that arrived while the turn before still worked lies further back, so it's missed.
export async function probeOwnTurn(
  reads: OwnTurnReads,
  wired: WiredRead,
  action: Pick<ActionOrigin, 'cause'>,
): Promise<boolean> {
  const threadID = findAskingThread(action.cause);

  if (threadID === null) {
    return false;
  }

  const uses = await reads.readToolUses(wired, { threadID, turn: 'open', limit: 0 });

  if (uses.turn === null) {
    return false;
  }

  const startedSeq = uses.turn.startedSeq;

  let page = await reads.readRecord(wired, threadID, { isNewest: true, limit: PAGE });

  let hasOwnMessage = false;

  while (page.length > 0) {
    for (const message of page.toReversed()) {
      const isThreadsOwn = message.from.kind === 'thread' && message.from.threadID === threadID;

      if (isThreadsOwn && message.seq < startedSeq) {
        return hasOwnMessage;
      }

      if (!isThreadsOwn && !isFromUser(message)) {
        return false;
      }

      hasOwnMessage ||= !isThreadsOwn;
    }

    const [oldest] = page;

    page =
      oldest === undefined
        ? []
        : await reads.readRecord(wired, threadID, { before: oldest.id, limit: PAGE });
  }

  return hasOwnMessage;
}
