import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, WiredRead } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { createOrdinaryThreads } from '../../ordinary/create-ordinary-threads.ts';
import { readKeptMessage } from '../../ordinary/read-kept-message.ts';
import { forgetInput, forgetOutput } from '../schema/forget-input.ts';
import type { ForgetInput, Forgotten } from '../schema/forget-input.ts';
import { forgetRefusal } from '../schema/forget-refusal.ts';
import type { ChatKit, ChatScope, CreateConversationOptions } from '../types.ts';
import { pickForgetTarget } from './pick-forget-target.ts';
import { readGone } from './read-gone.ts';
import { readMessageWords } from './read-message-words.ts';
import { readOwnCall } from './read-own-call.ts';
import type { ChatThread } from './types.ts';
import { writeMessageForgotten } from './write-message-forgotten.ts';

const DESCRIPTION = [
  'Forgets one message of this conversation, or the record and the result of one tool call of yours.',
  'It erases the selected record. Other records, including past model requests and transcripts, can still repeat those words.',
  'Use it when {{ owner.name }} asks you to forget something that was said or read here.',
  "It can't be undone. What you wrote to make a call stays, and so does a memory or a note that quotes the words.",
].join(' ');

// The message keeps its place, its author and its time. The record that a delivered message came from
// stays. The line of a fresh start holds no words, so there is no message to forget.
export function buildChatForget(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'readToolUses' | 'wordForUser'>,
  ordinary?: Pick<ReturnType<typeof createOrdinaryThreads>, 'readForgetTarget' | 'forgetMessage'>,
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
      const canonical =
        input.messageID === undefined
          ? null
          : await ordinary?.readForgetTarget(tx.wired, input.messageID);

      if (canonical !== undefined && canonical !== null) {
        return canonical.erased ? refuse({ kind: 'already-forgotten' } as const) : undefined;
      }

      const gone = await readGone(chat, options, tx, pickForgetTarget(input));

      return gone === null ? undefined : refuse(gone);
    },
    impact: async (input, tx) => {
      const canonical =
        input.messageID === undefined
          ? null
          : await ordinary?.readForgetTarget(tx.wired, input.messageID);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: false,
        uses: [
          canonical === undefined || canonical === null
            ? pickSubject(input)
            : { type: 'conversation.message', id: canonical.messageID },
        ],
      };
    },

    sources: () => [],
    describe: (input, tx, action) =>
      match(pickForgetTarget(input))
        .with({ kind: 'message' }, async (target) => ({
          sentence: 'Forget this message',
          fields: [
            {
              label: 'Message',
              value: await readForgetWords({ chat, options, ordinary }, tx, target.messageID),
            },
          ],
          approveLabel: 'Forget',
        }))
        .with({ kind: 'call' }, async (target) => ({
          sentence: 'Forget the record and the result of a tool call',
          fields: await readCallFields(options, tx.wired, action, target.actionID),
          approveLabel: 'Forget',
        }))
        .exhaustive(),
    apply: async (tx, input) => {
      await chat.open(tx.wired);

      const target = pickForgetTarget(input);

      if (target.kind === 'message' && ordinary !== undefined) {
        const canonical = await ordinary.readForgetTarget(tx.wired, target.messageID);

        if (canonical !== null) {
          const forgotten = await ordinary.forgetMessage(tx.wired, {
            threadID: canonical.threadID,
            messageID: canonical.messageID,
          });

          return forgotten.kind === 'forgotten' ? done<Forgotten>(forgotten) : refuse(forgotten);
        }
      }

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

          return done<Forgotten>({ kind: 'forgotten' });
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

interface ForgetReads {
  readonly chat: ChatThread;
  readonly options: Pick<CreateConversationOptions, 'wordForUser'>;
  readonly ordinary: Pick<ReturnType<typeof createOrdinaryThreads>, 'readForgetTarget'> | undefined;
}

async function readForgetWords(
  reads: ForgetReads,
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<string> {
  const canonical = await reads.ordinary?.readForgetTarget(tx.wired, messageID);

  return canonical === undefined || canonical === null
    ? readShownText(reads.chat, reads.options, tx, messageID)
    : (canonical.text ?? GONE);
}

async function readShownText(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
  tx: ReadTx<ChatScope>,
  messageID: string,
): Promise<string> {
  const message = await readKeptMessage(tx, messageID, chat.readRecord);

  if (message === null || message.state === 'forgotten') {
    return GONE;
  }

  return message.state === 'damaged'
    ? 'could not be opened'
    : readMessageWords(tx.wired, message, options);
}

const CALL_STAYS =
  'What nixie wrote to make this call and the result it read, in the transcript, where nixie can still find them. What the call made stays too, such as a file.';

// A result can be very long, so the card names the call.
async function readCallFields(
  options: Pick<CreateConversationOptions, 'readToolUses'>,
  wired: WiredRead,
  asked: ActionOrigin | undefined,
  actionID: string,
) {
  const call = asked === undefined ? null : await readOwnCall(wired, options, asked, actionID);

  return call === null
    ? [{ label: 'Tool', value: GONE }]
    : [
        { label: 'Tool', value: call.name },
        { label: 'Used', value: new Date(call.atMs).toISOString() },
        { label: 'Stays', value: CALL_STAYS },
      ];
}
