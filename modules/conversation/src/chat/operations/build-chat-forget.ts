import { done, refuse } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { forgetInput, forgetOutput } from '../schema/forget-input.ts';
import type { ForgetInput, Forgotten } from '../schema/forget-input.ts';
import { forgetRefusal } from '../schema/forget-refusal.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import { pickForgetTarget } from './pick-forget-target.ts';
import { readGone } from './read-gone.ts';
import { readMessageWords } from './read-message-words.ts';
import { readOwnCall } from './read-own-call.ts';
import type { ChatThread } from './types.ts';
import { writeMessageForgotten } from './write-message-forgotten.ts';

const DESCRIPTION = [
  'Forgets one message of this conversation, or the record and the result of one tool call of yours.',
  'It erases the words for good, and what was copied from them.',
  'Use it when {{ owner.name }} asks you to forget something that was said or read here, or when a message or a tool result holds something that should not be kept, such as a password.',
  "It can't be undone. What you wrote to make a call stays, and so does a memory or a note that quotes the words.",
].join(' ');

// The message keeps its place, its author and its time. A delivered copy leaves its source and names
// it. The line of a fresh start holds no words, so there is no message to forget.
export function buildChatForget(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'readToolUses' | 'wordForUser'>,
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
      const gone = await readGone(chat, options, tx, pickForgetTarget(input));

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
    describe: (input, tx) =>
      match(pickForgetTarget(input))
        .with({ kind: 'message' }, async (target) => ({
          sentence: 'Forget a message and the records it copied',
          fields: [
            {
              label: 'Message',
              value: await readShownText(chat, options, tx.wired, target.messageID),
            },
          ],
          approveLabel: 'Forget',
        }))
        .with({ kind: 'call' }, async (target) => ({
          sentence: 'Forget the record and the result of a tool call',
          fields: await readCallFields(options, tx.wired, target.actionID),
          approveLabel: 'Forget',
        }))
        .exhaustive(),
    apply: async (tx, input) => {
      await chat.open(tx.wired);

      const target = pickForgetTarget(input);

      // A card can wait for days, so it looks again.
      const gone = await readGone(chat, options, tx, target);

      if (gone !== null) {
        return refuse(gone);
      }

      return match(target)
        .with({ kind: 'message' }, (message) =>
          writeMessageForgotten(chat, options, tx, message.messageID),
        )
        .with({ kind: 'call' }, async (call) => {
          await tx.forget({ type: 'kernel.action', id: call.actionID });

          return done<Forgotten>({ kind: 'forgotten', sources: [] });
        })
        .exhaustive();
    },
  });
}

function pickSubject(input: ForgetInput) {
  return match(pickForgetTarget(input))
    .with({ kind: 'message' }, (target) => ({ type: 'threads.message', id: target.messageID }))
    .with({ kind: 'call' }, (target) => ({ type: 'kernel.action', id: target.actionID }))
    .exhaustive();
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

const CALL_STAYS =
  'What nixie wrote to make this call, in its own record. What the call made stays too, such as a file.';

// A result can be very long, so the card names the call.
async function readCallFields(
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  wired: WiredRead,
  actionID: string,
) {
  const call = await readOwnCall(wired, options, actionID);

  return call === null
    ? [{ label: 'Tool', value: GONE }]
    : [
        { label: 'Tool', value: call.name },
        { label: 'Used', value: new Date(call.atMs).toISOString() },
        { label: 'Stays', value: CALL_STAYS },
      ];
}
