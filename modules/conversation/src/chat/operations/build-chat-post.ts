import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { FILES_ISSUE, postInput, postOutput, postRefusal } from '../../operations/post-input.ts';
import type { PostOutput } from '../../operations/post-input.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { ChatKit, ChatScope, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';

// Each file is checked as the message is delivered and not as a field, so a repeat of a post whose file
// has gone still answers the first message.
const input = postInput.extend({
  files: z
    .array(z.string())
    .refine((files) => new Set(files).size === files.length, { error: FILES_ISSUE })
    .optional(),
});

// With a key, a repeat from the same actor posts nothing and answers the first message, even after a
// restart or a forget. A message posts with all its files given to the conversation's thread, or not at
// all.
export function buildChatPost(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'readDeviceName'>,
) {
  return kit.operation({
    description: 'Posts a message in the conversation.',
    input,
    output: postOutput,
    refusal: postRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-file'
        ? 'The message holds a file you can no longer open. Post it without that file, or upload the file again.'
        : 'The message holds more files of one kind than a message takes.',
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (asked) => ({
      sentence: 'Post a message in the conversation',
      fields: [
        { label: 'Message', value: asked.text },
        ...(asked.files ?? []).map((fileID) => ({
          label: 'File',
          file: { type: FILE_SUBJECT_TYPE, id: fileID },
        })),
      ],
      approveLabel: 'Post',
    }),
    apply: async (tx, asked) => {
      const fileIDs = asked.files ?? [];

      const session = await options.readDeviceName?.(tx.wired, tx.action.cause);

      await chat.open(tx.wired);

      const delivered = await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'posted', {
        key: `${tx.action.actor.id}/${asked.key ?? tx.newID()}`,
        value: {
          text: asked.text,
          ...(fileIDs.length === 0 ? {} : { fileIDs }),
          ...(session === undefined || session === null ? {} : { session }),
          ...(asked.zone === undefined ? {} : { zone: asked.zone }),
          ...(asked.writtenAtMs === undefined ? {} : { writtenAtMs: asked.writtenAtMs }),
        },
        copies: [],
        wake: true,
        from: { action: tx.action },
      });

      if (delivered.kind === 'no-file' || delivered.kind === 'too-many-files') {
        return refuse(delivered);
      }

      invariant(delivered.kind === 'accepted', 'the conversation never ends');

      const messageID = delivered.messageID;

      return delivered.isRepeat === true
        ? done<PostOutput>({
            messageID,
            repeat: await readRepeat(tx, chat, messageID, { text: asked.text, fileIDs }),
          })
        : done<PostOutput>({ messageID });
    },
  });
}

interface Posting {
  readonly text: string;
  readonly fileIDs: readonly string[];
}

// A forgotten first message can't be compared, so its repeat counts as the same text. Other files with
// the same words make another message, so they count as other text. Another zone or written time makes
// no other message.
async function readRepeat(
  tx: ReadTx<ChatScope>,
  chat: ChatThread,
  messageID: string,
  posting: Posting,
): Promise<'same-text' | 'other-text'> {
  const [first] = await chat.readMessages(tx.wired, { messageID, limit: 1 });

  if (first === undefined || !CHAT_MESSAGE_TYPES.posted.is(first) || first.value === null) {
    return 'same-text';
  }

  const isSameFiles = JSON.stringify(first.value.fileIDs ?? []) === JSON.stringify(posting.fileIDs);

  return first.value.text === posting.text && isSameFiles ? 'same-text' : 'other-text';
}
