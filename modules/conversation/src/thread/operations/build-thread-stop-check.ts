import { done, refuse } from '@heynixie/kernel';
import type { ChatKit } from '../../chat/types.ts';
import { readCaller } from '../read-caller.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { stopCheckInput } from '../schema/stop-check-input.ts';
import { stopCheckOutput } from '../schema/stop-check-output.ts';
import { stopCheckRefusal } from '../schema/stop-check-refusal.ts';
import { readThreadInboxes } from '../state/read-thread-inboxes.ts';
import type { ThreadParts } from '../types.ts';
import { writeCheckEnded } from '../write-check-ended.ts';

const DESCRIPTION = [
  'Stops the check that the indicated message started, and closes its open approvals.',
  'The thread stays open. Future scheduled checks are unaffected.',
].join(' ');

// The thread stays open, and a message there goes on with the work, so it counts as undoable.
export function buildThreadStopCheck(kit: ChatKit, parts: ThreadParts) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'threads_stop',
    input: stopCheckInput,
    output: stopCheckOutput,
    refusal: stopCheckRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'stale'
        ? 'That message started no check that still runs.'
        : 'There is no thread with that ID.',
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stop a check', fields: [], approveLabel: 'Stop' }),
    apply: async (tx, asked) => {
      const caller = await readCaller(tx, parts.options, {
        actorID: tx.action.actor.id,
        cause: tx.action.cause,
      });

      const access = await readThreadAccess(tx, caller, asked.threadID);

      // Only who may read a thread may end work in it, so an address to post to stops nothing.
      if (!access.isReadable) {
        return refuse({ kind: 'not-found' as const });
      }

      const inboxes = await readThreadInboxes(tx, asked.threadID);

      const check = inboxes.find(
        (inbox) =>
          inbox.kind === 'check' &&
          inbox.state === 'open' &&
          inbox.start_message_id === asked.messageID,
      );

      if (check === undefined) {
        return refuse({ kind: 'stale' as const });
      }

      await writeCheckEnded(tx, parts, check, {
        state: 'stopped',
        resultID: null,
        failure: null,
        enderInboxID: caller.kind === 'inbox' ? caller.inbox.inboxID : null,
      });

      return done({ threadID: asked.threadID });
    },
  });
}
