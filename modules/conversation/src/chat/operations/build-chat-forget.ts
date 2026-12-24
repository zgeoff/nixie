import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import { forgetInput, forgetOutput } from '../schema/forget-input.ts';
import { forgetRefusal } from '../schema/forget-refusal.ts';
import type { ForgetRefusal } from '../schema/forget-refusal.ts';
import type { ChatKit, ChatScope, CreateConversationOptions } from '../types.ts';
import { readMessageWords } from './read-message-words.ts';
import { toSentenceStart } from './to-sentence-start.ts';
import type { ChatThread } from './types.ts';

// Erases what the message says, with every copy of it, and tells the assistant that it went. The
// message keeps its place, its author and its time. A delivered copy leaves its source and names it.
// The line of a fresh start holds no words, so there is no message to forget.
export function buildChatForget(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'wordForUser'>,
) {
  return kit.operation({
    description: 'Forgets a message: erases its words and the records that copied them.',
    input: forgetInput,
    output: forgetOutput,
    refusal: forgetRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'already-forgotten' }, () => 'The message is forgotten already.')
        .with({ kind: 'not-found' }, () => 'There is no message with that ID to forget.')
        .exhaustive(),
    check: async (input, tx) => {
      const gone = await readGone(chat, tx, input.messageID);

      return gone === undefined ? undefined : refuse(gone);
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [{ type: 'threads.message', id: input.messageID }],
    }),

    // The answer holds no words, so no later forget may erase the record that the message went.
    sources: () => [],
    describe: async (input, tx) => {
      const shown = await readShownText(chat, options, tx, input.messageID);

      return {
        sentence: 'Forget a message and the records it copied',
        fields: [{ label: 'Message', value: shown }],
        approveLabel: 'Forget',
      };
    },
    apply: async (tx, input) => {
      const messageID = input.messageID;

      await chat.open(tx.wired);

      const gone = await readGone(chat, tx, messageID);

      if (gone !== undefined) {
        return refuse(gone);
      }

      const forgotten = await chat.forgetMessage(tx.wired, messageID);

      if (forgotten.kind !== 'forgotten') {
        return refuse(forgotten);
      }

      await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'forgotten', {
        key: `forgotten/${messageID}`,
        value: CHAT_MESSAGE_TYPES.forgotten.value.parse({
          messageID,
          ownerName: toSentenceStart(options.ownerName),
        }),
        copies: [],
        wake: false,
      });

      return done({
        kind: 'forgotten',
        sources: forgotten.copies.map((copy) => ({
          sender: forgotten.sender,
          type: copy.type,
          id: copy.id,
        })),
        ...(forgotten.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      });
    },
  });
}

async function readGone(
  chat: ChatThread,
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<ForgetRefusal | undefined> {
  const [message] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

  if (message === undefined || CHAT_MESSAGE_TYPES.startedFresh.is(message)) {
    return { kind: 'not-found' };
  }

  return message.state === 'forgotten' ? { kind: 'already-forgotten' } : undefined;
}

const GONE = 'gone, or already forgotten';

async function readShownText(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<string> {
  const [message] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

  if (message === undefined || message.state === 'forgotten') {
    return GONE;
  }

  return message.state === 'damaged'
    ? 'could not be opened'
    : readMessageWords(tx.wired, message, options);
}
