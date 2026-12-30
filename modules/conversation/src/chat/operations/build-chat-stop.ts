import { done } from '@heynixie/kernel';
import { STOPPED_KIND, STOP_SUBJECT_TYPE } from '../constants.ts';
import { stopInput } from '../schema/stop-input.ts';
import { stopOutput } from '../schema/stop-output.ts';
import type { ChatKit } from '../types.ts';
import type { ChatThread } from './types.ts';

// The ordinary conversation uses an empty list to stop the turn of each of its agents and a list of
// sends to cancel those sends independently. The original bundled stop is retained for distributions without ordinary threads.
export function buildChatStop(kit: ChatKit, chat: ChatThread, ordinary = false) {
  return kit.operation({
    description: ordinary
      ? 'Stops the conversation when no send IDs are given, or cancels only the queued sends it names. A send that has begun finishes.'
      : 'Stops the running turn of the conversation, cancels its held approvals and stops the queued sends it names. One that has begun finishes.',
    input: stopInput,
    output: stopOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence:
        ordinary && input.sendIDs.length > 0
          ? 'Cancel queued sends in the conversation'
          : 'Stop the conversation',
      fields: [],
    }),
    apply: async (tx, input) => {
      await chat.open(tx.wired);

      if (!ordinary) {
        await chat.interrupt(tx.wired, { rejectHeldApprovals: 'The conversation was stopped.' });
      } else if (input.sendIDs.length === 0) {
        await chat.interrupt(tx.wired);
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
