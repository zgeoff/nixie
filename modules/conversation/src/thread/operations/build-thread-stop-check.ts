import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { ChatKit, ChatScope } from '../../chat/types.ts';
import { pickFirstLine } from '../pick-first-line.ts';
import { readCaller } from '../read-caller.ts';
import { readThreadAccess } from '../read-thread-access.ts';
import { stopCheckInput } from '../schema/stop-check-input.ts';
import type { StopCheckInput } from '../schema/stop-check-input.ts';
import { stopCheckOutput } from '../schema/stop-check-output.ts';
import { stopCheckRefusal } from '../schema/stop-check-refusal.ts';
import type { StopCheckRefusal } from '../schema/stop-check-refusal.ts';
import { readMessageText } from '../state/read-message-text.ts';
import { readThreadInboxes } from '../state/read-thread-inboxes.ts';
import type { Caller, InboxRow, ThreadParts } from '../types.ts';
import { writeCheckEnded } from '../write-check-ended.ts';

const DESCRIPTION = [
  'Stops the check that the indicated message started, and closes its open approvals.',
  'The thread stays open. Future scheduled checks are unaffected.',
].join(' ');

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
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),

    // Refused here, no card is raised, so a card names only a check that its asker may stop.
    check: async (asked, tx) => {
      const found = await readStoppable(tx, parts, tx.action, asked);

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    describe: async (asked, tx) => {
      const name = await readCheckName(tx, parts, asked);

      return {
        sentence: 'Stop a check',
        fields: [{ label: 'Check', value: name }],
        approveLabel: 'Stop',

        // Two checks can have the same words, and their cards stay apart.
        basis: asked.messageID,
      };
    },
    apply: async (tx, asked) => {
      const found = await readStoppable(tx, parts, tx.action, asked);

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      await writeCheckEnded(tx, parts, found.check, {
        state: 'stopped',
        resultID: null,
        failure: null,
        enderInboxID: found.caller.kind === 'inbox' ? found.caller.inbox.inboxID : null,
      });

      return done({ threadID: asked.threadID });
    },
  });
}

type Stoppable =
  | { readonly kind: 'stoppable'; readonly check: InboxRow; readonly caller: Caller }
  | { readonly kind: 'refused'; readonly refusal: StopCheckRefusal };

// The running check that the message started, where the caller may end it.
async function readStoppable(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  action: Pick<ActionOrigin, 'actor' | 'cause'>,
  asked: StopCheckInput,
): Promise<Stoppable> {
  const caller = await readCaller(tx, parts.options, {
    actorID: action.actor.id,
    cause: action.cause,
  });

  const access = await readThreadAccess(tx, caller, asked.threadID);

  // Only who may read a thread may end work in it, so an address to post to stops nothing.
  if (!access.isReadable) {
    return { kind: 'refused', refusal: { kind: 'not-found' } };
  }

  const check = await readStartedCheck(tx, asked);

  if (check === undefined || check.state !== 'open') {
    return { kind: 'refused', refusal: { kind: 'stale' } };
  }

  return { kind: 'stoppable', check, caller };
}

async function readStartedCheck(
  tx: ReadTx<ChatScope>,
  asked: StopCheckInput,
): Promise<InboxRow | undefined> {
  const inboxes = await readThreadInboxes(tx, asked.threadID);

  return inboxes.find(
    (inbox) => inbox.kind === 'check' && inbox.start_message_id === asked.messageID,
  );
}

// What the card calls the check: the first line of what started it.
async function readCheckName(
  tx: ReadTx<ChatScope>,
  parts: ThreadParts,
  asked: StopCheckInput,
): Promise<string> {
  const check = await readStartedCheck(tx, asked);

  if (check === undefined) {
    return 'No check that this message started';
  }

  const text = await readMessageText(tx, parts, check.inbox_id, asked.messageID);

  const line = pickFirstLine(text ?? '');

  return line === '' ? 'A check whose first message is forgotten' : line;
}
