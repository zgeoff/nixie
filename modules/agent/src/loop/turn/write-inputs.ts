import type { WriteTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import { EVENTS_TYPE, LOOP_KINDS } from '../constants.ts';
import type { TurnGaps } from '../render/format-turn-gaps.ts';
import { toFilesClear } from '../state/to-files-clear.ts';
import type { KeptFiles } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import type { Batch } from './pick-batch.ts';
import { pickDeviceFacts } from './pick-device-facts.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { pickTurnScope } from './pick-turn-scope.ts';
import { toPastedPayload } from './to-pasted-payload.ts';
import type { LoopThread, UnreadMessage } from './types.ts';

export interface TakenInputs extends Batch {
  readonly turnID: string;
  readonly zone: string;

  // The gaps before the turn, for messages that start one.
  readonly gaps?: TurnGaps;

  // The turn had these messages before, and lost its copies.
  readonly isReadAgain?: true;

  // The files of each message, by the message's ID.
  readonly kept: ReadonlyMap<string, KeptFiles>;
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
        zone: taken.zone,
        messageID: message.messageID,
        source: { type: message.source.type, id: message.source.id },
        sentAtMs: message.atMs,
        ...pickMessageTags(message),
        ...pickMessageShownItems(message),
        ...pickWake(message),
        ...(taken.isEnded && message === kept.at(-1) ? { endsBatch: true } : {}),
        ...toFilesClear(taken.kept.get(message.messageID) ?? {}),
        ...(message === kept[0] ? { ...taken.gaps } : {}),
        ...(taken.isReadAgain === undefined ? {} : { isReadAgain: true }),
        ...pickTurnScope(thread),
      },
      payload: {
        text: message.text,
        from: message.from,
        ...(message.sender === undefined ? {} : { sender: message.sender }),
        ...toPastedPayload(message),
        ...pickDeviceFacts(message),
        ...(message.changed === undefined ? {} : { changed: { ...message.changed } }),
        ...(message.isSpoken === true ? { isSpoken: true } : {}),
      },
      references: [
        { role: 'copies', target: message.source },
        { role: 'quotes', target: message.source },
        ...(message.namedFiles ?? []).map((target) => ({ role: 'copies', target })),
      ],
    });
  }
}

// A malformed shown item is dropped, never stored: the loop stores shown items in the clear, and a gate treats a
// missing shown item as unseen.
function pickMessageShownItems(message: ThreadMessage): { shownItems?: string[] } {
  const shownItems = (message.shownItems ?? []).filter(
    (shownItem) => pickShownItemIssue([shownItem]) === null,
  );

  return shownItems.length === 0 ? {} : { shownItems };
}

// When the message was due, so later news can say that a hold kept it back. A hold keeps none of the
// user's own.
function pickWake(message: UnreadMessage): { wokeAtMs?: number } {
  return message.wakesAtMs === null || message.isFromUser
    ? {}
    : { wokeAtMs: message.dueAtMs ?? message.wakesAtMs };
}
