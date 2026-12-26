import { done } from '@heynixie/kernel';
import { STOPPED_KIND, STOP_SUBJECT_TYPE } from '../constants.ts';
import { stopInput } from '../schema/stop-input.ts';
import { stopOutput } from '../schema/stop-output.ts';
import type { ChatKit } from '../types.ts';
import type { ChatThread } from './types.ts';

// Ends the turn and calls off the sends it queued, in one commit. Unanswered cards stay open, and the
// page holds the conversation and ends its timers itself.
export function buildChatStop(kit: ChatKit, chat: ChatThread) {
  return kit.operation({
    description:
      'Stops the running turn of the conversation, cancels its held approvals and stops the queued sends it names. One that has begun finishes.',
    input: stopInput,
    output: stopOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stop the conversation', fields: [] }),
    apply: async (tx, input) => {
      await chat.open(tx.wired);
      await chat.interrupt(tx.wired, { rejectHeldApprovals: 'The conversation was stopped.' });

      await tx.append({
        kind: STOPPED_KIND,
        subject: tx.newSubject(STOP_SUBJECT_TYPE),
        clear: { sendIDs: input.sendIDs },
      });

      return done({ stopped: input.sendIDs });
    },
  });
}
