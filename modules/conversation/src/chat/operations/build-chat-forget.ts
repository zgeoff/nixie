import { done } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import { forgetInput, forgetOutput } from '../schema/forget-input.ts';
import type { Forgotten } from '../schema/forget-input.ts';
import type { ChatKit, ChatScope, CreateConversationOptions } from '../types.ts';
import { readMessageWords } from './read-message-words.ts';
import { toSentenceStart } from './to-sentence-start.ts';
import type { ChatThread } from './types.ts';

const GONE = 'gone, or already forgotten';

// Erases what the message says, with every copy of it, and tells the assistant that it went. The
// message keeps its place, its author and its time. A delivered copy leaves its source and names it.
// The line of a fresh start holds no words, so there is no message to forget.
export function buildChatForget(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'wordForUser'>,
) {
  const readShownText = async (
    tx: ReadTx<ChatScope>,
    messageID: string,
  ): Promise<{ readonly text: string; readonly isSpent: boolean }> => {
    const [message] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

    if (
      message === undefined ||
      message.state === 'forgotten' ||
      CHAT_MESSAGE_TYPES.startedFresh.is(message)
    ) {
      return { text: GONE, isSpent: true };
    }

    if (message.state === 'damaged') {
      return { text: 'could not be opened', isSpent: false };
    }

    const words = await readMessageWords(tx.wired, message, options);

    return { text: words, isSpent: false };
  };

  return kit.operation({
    description: 'Forgets a message: erases its words and the records that copied them.',
    input: forgetInput,
    output: forgetOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),

    // The answer holds no words, so no later forget may erase the record that the message went.
    sources: () => [],
    describe: async (input, tx) => {
      const shown = await readShownText(tx, input.messageID);

      return {
        sentence: 'Forget a message and the records it copied',
        fields: [{ label: 'Message', value: shown.text }],
        approveLabel: 'Forget',
        ...(shown.isSpent ? { approvingChangesNothing: true as const } : {}),
      };
    },
    apply: async (tx, input) => {
      const messageID = input.messageID;

      await chat.open(tx.wired);

      const [message] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

      if (message !== undefined && CHAT_MESSAGE_TYPES.startedFresh.is(message)) {
        return done({ kind: 'not-found' });
      }

      const gone = await chat.forgetMessage(tx.wired, messageID);

      if (gone.kind === 'forgotten') {
        await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'forgotten', {
          key: `forgotten/${messageID}`,
          value: CHAT_MESSAGE_TYPES.forgotten.value.parse({
            messageID,
            ownerName: toSentenceStart(options.ownerName),
          }),
          copies: [],
          wake: false,
        });
      }

      return done(
        match(gone)
          .returnType<Forgotten>()
          .with({ kind: 'forgotten' }, (one) => ({
            kind: 'forgotten',
            sources: one.copies.map((copy) => ({
              sender: one.sender,
              type: copy.type,
              id: copy.id,
            })),
            ...(one.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
          }))
          .with({ kind: 'already-forgotten' }, { kind: 'not-found' }, (one) => one)
          .exhaustive(),
      );
    },
  });
}
