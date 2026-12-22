import type { WriteTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import { EVENTS_TYPE, LOOP_KINDS } from '../constants.ts';
import type { TurnGaps } from '../render/format-turn-gaps.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickDeviceFacts } from './pick-device-facts.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import type { LoopThread } from './types.ts';

export interface TakenInputs {
  readonly turnID: string;
  readonly messages: readonly ThreadMessage[];

  // The gaps before the turn, for messages that start one.
  readonly gaps?: TurnGaps;
}

// Keeps each message that still has words as an input of the turn, in the caller's transaction, apart
// from an event, which the turn's news tells. The first carries the gaps before the turn it starts.
export async function writeInputs(
  tx: WriteTx<LoopScope>,
  thread: LoopThread,
  taken: TakenInputs,
): Promise<void> {
  const kept = taken.messages.filter(
    (message) => message.text !== null && message.messageType !== EVENTS_TYPE,
  );

  for (const message of kept) {
    await appendLoopEvent(tx, thread.threadID, LOOP_KINDS.input, {
      clear: {
        turnID: taken.turnID,
        messageID: message.messageID,
        source: { type: message.source.type, id: message.source.id },
        sentAtMs: message.atMs,
        ...pickMessageTags(message),
        ...pickMessageMarks(message),
        ...(message === kept[0] ? { ...taken.gaps } : {}),
        ...pickTurnScope(thread),
      },
      payload: {
        text: message.text,
        from: message.from,
        ...(message.sender === undefined ? {} : { sender: message.sender }),
        ...pickDeviceFacts(message),
      },
      references: [
        { role: 'copies', target: message.source },
        { role: 'quotes', target: message.source },
      ],
    });
  }
}

// A malformed mark is dropped, never stored: the loop stores marks in the clear, and a gate treats a
// missing mark as unseen.
function pickMessageMarks(message: ThreadMessage): { marks?: string[] } {
  const marks = (message.marks ?? []).filter((mark) => pickMarkIssue([mark]) === null);

  return marks.length === 0 ? {} : { marks };
}
