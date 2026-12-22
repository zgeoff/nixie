import type { WriteTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import type { LoopThread } from './types.ts';

// Keeps each message that still has words as an input of the turn, in the caller's transaction.
export async function writeInputs(
  tx: WriteTx<LoopScope>,
  thread: LoopThread,
  turnID: string,
  inputs: readonly ThreadMessage[],
): Promise<void> {
  for (const message of inputs) {
    if (message.text === null) {
      continue;
    }

    await appendLoopEvent(tx, thread.threadID, LOOP_KINDS.input, {
      clear: {
        turnID,
        messageID: message.messageID,
        source: { type: message.source.type, id: message.source.id },
        sentAtMs: message.atMs,
        ...pickMessageTags(message),
        ...pickMessageMarks(message),
        ...pickTurnScope(thread),
      },
      payload: {
        text: message.text,
        from: message.from,
        ...(message.sender === undefined ? {} : { sender: message.sender }),
      },
      references: [{ role: 'copies', target: message.source }],
    });
  }
}

// A malformed mark is dropped, never stored: the loop stores marks in the clear, and a gate treats a
// missing mark as unseen.
function pickMessageMarks(message: ThreadMessage): { marks?: string[] } {
  const marks = (message.marks ?? []).filter((mark) => pickMarkIssue([mark]) === null);

  return marks.length === 0 ? {} : { marks };
}
