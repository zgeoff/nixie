import type { Received } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { modelThreads } from '@heynixie/model-loop';
import { messages } from '@heynixie/threads';
import { ASSISTANT_SENDER, CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import type { PostTx, PostedMessage } from '../operations/build-post-message.ts';
import type { ConversationRunning, ConversationScope, ReceivedItem } from '../types.ts';
import { CONVERSATION_MESSAGES } from './conversation-messages.ts';
import { receiveMessage } from './receive-message.ts';

// What the conversation names in its uses: one thread that a model runs, and the words it hears.
export function buildConversationUses(running: ConversationRunning) {
  return {
    threads: messages(CONVERSATION_MESSAGES),
    home: modelThreads<ConversationScope>({
      slots: 1,
      system: running.system,
      ...(running.idleWake === undefined ? {} : { idleWake: running.idleWake }),

      // The user's own view keeps the reply, and forgetting it there erases the thread's copy.
      replied: async (tx, reply) => {
        const kept = await receiveMessage(tx, ASSISTANT_SENDER, {
          key: reply.key,
          text: reply.text,
        });

        return kept.kind === 'accepted' ? [{ type: MESSAGE_SUBJECT_TYPE, id: kept.receipt }] : [];
      },
    }),
  };
}

type Uses = ReturnType<typeof buildConversationUses>;

// Tells the conversation's one thread what the user wrote and what another feature delivered.
export function buildHomeThread(
  uses: Uses,
  running: Pick<ConversationRunning, 'messageTypes' | 'ownerOnlySenders'>,
) {
  return {
    open: (tx: WriteTx<ConversationScope>) => openHome(tx, uses),
    told: async (tx: PostTx, posted: PostedMessage): Promise<void> => {
      await openHome(tx, uses);

      await uses.threads.deliver(tx.wired, CONVERSATION_THREAD_ID, 'text', {
        key: posted.messageID,
        value: {
          text: posted.text,
          files: [],
          ...(posted.pasted === undefined ? {} : { pasted: posted.pasted }),
          ...(posted.sessionLabel === undefined ? {} : { session: posted.sessionLabel }),
        },
        copies: [{ type: MESSAGE_SUBJECT_TYPE, id: posted.messageID }],
        wake: true,
        from: { action: tx.action },
      });
    },
    hear: async (
      tx: WriteTx<ConversationScope>,
      sender: string,
      item: ReceivedItem,
      received: Received,
    ): Promise<void> => {
      if (received.kind !== 'accepted' || !isHeard(sender, running.ownerOnlySenders ?? [])) {
        return;
      }

      await openHome(tx, uses);

      await uses.threads.deliver(tx.wired, CONVERSATION_THREAD_ID, 'received', {
        key: received.receipt,
        value: { sender, type: running.messageTypes?.[sender] ?? 'message', text: item.text },
        copies: [{ type: MESSAGE_SUBJECT_TYPE, id: received.receipt }],
        wake: true,
      });
    },
  };
}

// The assistant's own words, and what only the user sees, are no news to the thread.
function isHeard(sender: string, ownerOnlySenders: readonly string[]): boolean {
  return sender !== ASSISTANT_SENDER && !ownerOnlySenders.includes(sender);
}

// The conversation's one thread never ends.
async function openHome(tx: WriteTx<ConversationScope>, uses: Uses): Promise<void> {
  const known = await uses.threads.readThread(tx.wired, CONVERSATION_THREAD_ID);

  if (known === null) {
    await uses.home.open(tx.wired, {
      id: CONVERSATION_THREAD_ID,
      name: 'The conversation',
      cause: [],
    });
  }
}
