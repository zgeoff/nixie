import { done, refuse } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { forgetInput, forgetOutput } from '../schema/forget-input.ts';
import type { ForgetInput, Forgotten } from '../schema/forget-input.ts';
import { forgetRefusal } from '../schema/forget-refusal.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import { readGone } from './read-gone.ts';
import { readMessageWords } from './read-message-words.ts';
import { readOwnCall } from './read-own-call.ts';
import type { ChatThread } from './types.ts';
import { writeMessageForgotten } from './write-message-forgotten.ts';

const DESCRIPTION = [
  'Forgets one message of this conversation, or one tool call of yours with its input and its result.',
  'It erases the words for good, and what was copied from them.',
  'Use it when {{ owner.name }} asks you to forget something that was said or read here.',
  "It can't be undone, and a memory or a note that quotes the words keeps its own text.",
].join(' ');

// The message keeps its place, its author and its time. A delivered copy leaves its source and names
// it. The line of a fresh start holds no words, so there is no message to forget.
export function buildChatForget(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<
    CreateConversationOptions,
    'ownerName' | 'readCalls' | 'tellsForgets' | 'wordForUser'
  >,
) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'conversation_forget',
    input: forgetInput,
    output: forgetOutput,
    refusal: forgetRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'already-forgotten' }, () => 'It is forgotten already.')
        .with({ kind: 'not-found' }, () => 'There is nothing with that ID to forget.')
        .exhaustive(),
    check: async (input, tx) => {
      const gone = await readGone(chat, options, tx, input);

      return gone === null ? undefined : refuse(gone);
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [pickSubject(input)],
    }),

    // The answer holds no words, so no later forget may erase the record that the message went.
    sources: () => [],
    describe: async (input, tx) =>
      input.actionID === undefined
        ? {
            sentence: 'Forget a message and the records it copied',
            fields: [
              {
                label: 'Message',
                value: await readShownText(chat, options, tx.wired, input.messageID ?? ''),
              },
            ],
            approveLabel: 'Forget',
          }
        : {
            sentence: 'Forget a tool call, with its input and its result',
            fields: await readCallFields(options, tx.wired, input.actionID),
            approveLabel: 'Forget',
          },
    apply: async (tx, input) => {
      await chat.open(tx.wired);

      // A card can wait for days, so it looks again.
      const gone = await readGone(chat, options, tx, input);

      if (gone !== null) {
        return refuse(gone);
      }

      if (input.actionID === undefined) {
        return writeMessageForgotten(chat, options, tx, input.messageID ?? '');
      }

      await tx.forget({ type: 'kernel.action', id: input.actionID });

      return done<Forgotten>({ kind: 'forgotten', sources: [] });
    },
  });
}

function pickSubject(input: ForgetInput) {
  return input.actionID === undefined
    ? { type: 'threads.message', id: input.messageID ?? '' }
    : { type: 'kernel.action', id: input.actionID };
}

const GONE = 'gone, or already forgotten';

async function readShownText(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
  wired: WiredRead,
  messageID: string,
): Promise<string> {
  const [message] = await chat.readMessages(wired, { messageID, limit: 1 });

  if (message === undefined || message.state === 'forgotten') {
    return GONE;
  }

  return message.state === 'damaged'
    ? 'could not be opened'
    : readMessageWords(wired, message, options);
}

// A result can be very long, so the card names the call.
async function readCallFields(
  options: Pick<CreateConversationOptions, 'readCalls'>,
  wired: WiredRead,
  actionID: string,
) {
  const call = await readOwnCall(wired, options, actionID);

  return call === null
    ? [{ label: 'Tool', value: GONE }]
    : [
        { label: 'Tool', value: call.name },
        { label: 'Used', value: new Date(call.atMs).toISOString() },
      ];
}
