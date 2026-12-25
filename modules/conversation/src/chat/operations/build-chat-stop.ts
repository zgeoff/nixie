import { toSentenceStart } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import type { ActionID, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import { STOPPED_KIND, STOP_SUBJECT_TYPE } from '../constants.ts';
import { stopInput, stopOutput } from '../schema/stop-input.ts';
import type { StopInput } from '../schema/stop-input.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';

type StopOptions = Pick<CreateConversationOptions, 'ownerName' | 'readActionWork' | 'readToolUses'>;

// Ends the turn and calls off the sends it queued, in one commit. The turn's cards and timers stay, and
// so does a send of other work that the page named by mistake.
export function buildChatStop(kit: ChatKit, chat: ChatThread, options: StopOptions) {
  return kit.operation({
    description:
      'Stops the running turn of the conversation, and the queued sends of the conversation that it names. One that has begun finishes.',
    input: stopInput,
    output: stopOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stop the running turn', fields: [] }),
    apply: async (tx, input) => {
      await chat.open(tx.wired);

      const open = await options.readToolUses(tx.wired, {
        threadID: CONVERSATION_THREAD_ID,
        turn: 'open',
        limit: 0,
      });

      const kept = await readStoppable(tx.wired, input.sends, options);

      await chat.interrupt(tx.wired);

      if (kept.length > 0) {
        await tx.append({
          kind: STOPPED_KIND,
          subject: tx.newSubject(STOP_SUBJECT_TYPE),
          clear: { sends: kept.map((send) => ({ actionID: send.actionID, sendID: send.sendID })) },
        });
      }

      if (open.turn !== null || kept.length > 0) {
        await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'stopped', {
          key: `stopped/${tx.action.id}`,
          value: CHAT_MESSAGE_TYPES.stopped.value.parse({
            ownerName: toSentenceStart(options.ownerName),
            sends: kept.map((send) => ({
              actionID: send.actionID,
              ...(send.sentence === undefined ? {} : { sentence: send.sentence }),
            })),
          }),
          copies: kept.map((send) => ({ type: 'kernel.action', id: send.actionID })),
          wake: false,
        });
      }

      return done({
        stopped: kept.map((send) => ({ actionID: send.actionID, sendID: send.sendID })),
      });
    },
  });
}

// Those whose action works for the conversation and hasn't ended. The rest have gone, or aren't its own.
async function readStoppable(
  wired: WiredRead,
  sends: StopInput['sends'],
  options: Pick<StopOptions, 'readActionWork'>,
): Promise<StopInput['sends']> {
  const works = await Promise.all(
    sends.map((send) => options.readActionWork(wired, toTagged<ActionID>(send.actionID))),
  );

  return sends.filter((_send, index) => {
    const work = works[index] ?? null;

    return (
      work !== null && !work.isEnded && findAskingThread(work.cause) === CONVERSATION_THREAD_ID
    );
  });
}
