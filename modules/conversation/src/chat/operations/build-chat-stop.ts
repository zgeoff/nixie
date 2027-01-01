import { done, refuse } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { STOPPED_KIND, STOP_SUBJECT_TYPE } from '../constants.ts';
import { stopInput } from '../schema/stop-input.ts';
import { stopOutput } from '../schema/stop-output.ts';
import { UNKNOWN_THREAD_TEXT, unknownThreadRefusal } from '../schema/thread-control-refusal.ts';
import type { ChatKit } from '../types.ts';
import type { ChatThread } from './types.ts';

// With ordinary threads, an empty list stops the turn of each agent of the thread, and a list of sends
// cancels those sends independently. The original bundled stop is retained for distributions without
// ordinary threads.
export function buildChatStop(kit: ChatKit, chat: ChatThread, ordinary = false) {
  return kit.operation({
    description: ordinary
      ? 'Stops the turns of a thread when no send IDs are given, or cancels only the queued sends it names. A send that has begun finishes.'
      : 'Stops the running turn of a thread, cancels its held approvals and stops the queued sends it names. One that has begun finishes.',
    input: stopInput,
    output: stopOutput,
    refusal: unknownThreadRefusal,
    describeRefusal: () => UNKNOWN_THREAD_TEXT,
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: (input) => ({
      sentence:
        ordinary && input.sendIDs.length > 0
          ? 'Cancel queued sends in the conversation'
          : 'Stop the conversation',
      fields: [],
    }),
    apply: async (tx, input) => {
      const threadID = input.threadID;

      const hasThread = await chat.readHasThread(tx.wired, threadID);

      if (!hasThread) {
        return refuse({ kind: 'unknown-thread' } as const);
      }

      if (threadID === CONVERSATION_THREAD_ID) {
        await chat.open(tx.wired);
      }

      // A stop with ordinary threads leaves held approvals to their cards.
      const rejection = ordinary
        ? undefined
        : { rejectHeldApprovals: 'The conversation was stopped.' };

      if (!ordinary || input.sendIDs.length === 0) {
        const inboxIDs = await chat.readTurnInboxIDs(tx.wired, threadID);

        for (const inboxID of inboxIDs) {
          await chat.interrupt(tx.wired, inboxID, rejection);
        }
      }

      await tx.append({
        kind: STOPPED_KIND,
        subject: tx.newSubject(STOP_SUBJECT_TYPE),
        clear: { sendIDs: input.sendIDs },
      });

      return done({ stopped: input.sendIDs });
    },
  });
}
