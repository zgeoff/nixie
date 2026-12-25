import type { AgentService } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { AskingAction } from '@heynixie/memory';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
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

// Whether a message of the user's began the asking turn, and nobody else's came in with it. An action
// that an earlier turn asked for gets no. Two gaps stay: the read stops before a message that waited
// while the turn before still worked, and the record leaves out a late result.
export async function probeOwnTurn(
  reads: OwnTurnReads,
  wired: WiredRead,
  action: AskingAction,
): Promise<boolean> {
  const threadID = findAskingThread(action.cause);

  // A script acts on a thread of its own and can outlive the turn that began it, and no read says when
  // it began.
  const isScripts = action.cause.some(
    (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id !== threadID,
  );

  if (threadID === null || isScripts) {
    return false;
  }

  const uses = await reads.readToolUses(wired, { threadID, turn: 'open', limit: 0 });

  if (uses.turn === null || action.startedSeq < uses.turn.startedSeq) {
    return false;
  }

  const startedSeq = uses.turn.startedSeq;

  let page = await reads.readRecord(wired, threadID, { isNewest: true, limit: PAGE });

  let isBegunByUser = false;

  while (page.length > 0) {
    for (const message of page.toReversed()) {
      const isThreadsOwn = message.from.kind === 'thread' && message.from.threadID === threadID;
      const isBefore = message.seq < startedSeq;

      if (isThreadsOwn && isBefore) {
        return isBegunByUser;
      }

      if (!isThreadsOwn && !isFromUser(message)) {
        return false;
      }

      isBegunByUser ||= isBefore;
    }

    const [oldest] = page;

    page =
      oldest === undefined
        ? []
        : await reads.readRecord(wired, threadID, { before: oldest.id, limit: PAGE });
  }

  return isBegunByUser;
}
