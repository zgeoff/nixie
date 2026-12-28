import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { ORIGINAL_MEMBERSHIP_ID } from '../../thread/constants.ts';
import { readBoundAgentID } from '../../thread/read-bound-agent-id.ts';
import { UNAVAILABLE } from '../constants.ts';
import { isPastedPlaced } from '../schema/is-pasted-placed.ts';
import {
  FILES_ISSUE,
  TEXT_ISSUE,
  postInput,
  postOutput,
  postRefusal,
} from '../schema/post-input.ts';
import type { PostOutput } from '../schema/post-input.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import type { ChatThread } from './types.ts';
import { writeCutIn } from './write-cut-in.ts';

// Each file is checked as the message is delivered and not as a field, so a file that can't be given is
// a refusal that names it. A message needs words or a file.
const input = postInput
  .extend({
    files: z
      .array(z.string())
      .refine((files) => new Set(files).size === files.length, { error: FILES_ISSUE })
      .optional(),
  })
  .refine((asked) => asked.text.trim() !== '' || (asked.files ?? []).length > 0, {
    error: TEXT_ISSUE,
    path: ['text'],
  });

// One action posts one message, so a repeat under the action's own key answers the first message. A
// message posts with all its files given to the conversation's thread, or not at all.
export function buildChatPost(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'readAgentID' | 'readDeviceName' | 'readToolUses'>,
) {
  return kit.operation({
    description: 'Posts a message in the conversation.',
    input,
    output: postOutput,
    refusal: postRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with(
          { kind: 'no-file' },
          () =>
            'The message holds a file you can no longer open. Post it without that file, or upload the file again.',
        )
        .with(
          { kind: 'too-many-files' },
          () => 'The message holds more files of one kind than a message takes.',
        )
        .with({ kind: 'unavailable' }, () => UNAVAILABLE)
        .exhaustive(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (asked) => ({
      sentence: 'Post a message in the conversation',
      fields: [
        ...(asked.text.trim() === '' ? [] : [{ label: 'Message', value: asked.text }]),
        ...(asked.files ?? []).map((fileID) => ({
          label: 'File',
          file: { type: FILE_SUBJECT_TYPE, id: fileID },
        })),
      ],
      approveLabel: 'Post',
    }),
    apply: async (tx, asked) => {
      const agentID = await readBoundAgentID(tx, options, ORIGINAL_MEMBERSHIP_ID);

      if (agentID === null) {
        return refuse({ kind: 'unavailable' as const });
      }

      const fileIDs = asked.files ?? [];
      const pasted = asked.pasted ?? [];

      const session = await options.readDeviceName?.(tx.wired, tx.action.cause);

      await chat.open(tx.wired);

      const delivered = await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'posted', {
        key: tx.action.id,
        value: {
          text: asked.text,
          ...(pasted.length > 0 && isPastedPlaced(asked.text, pasted) ? { pasted } : {}),
          ...(fileIDs.length === 0 ? {} : { fileIDs }),
          ...(session === undefined || session === null ? {} : { session }),
          ...(asked.zone === undefined ? {} : { zone: asked.zone }),
          ...(asked.writtenAtMs === undefined ? {} : { writtenAtMs: asked.writtenAtMs }),
        },

        wake: true,
        from: { action: tx.action },
      });

      if (delivered.kind === 'no-file' || delivered.kind === 'too-many-files') {
        return refuse(delivered);
      }

      invariant(delivered.kind === 'accepted', 'the conversation never ends');

      await writeCutIn(
        tx.wired,
        { threadID: CONVERSATION_THREAD_ID, interrupt: (wired) => chat.interrupt(wired) },
        options,
      );

      return done<PostOutput>({ messageID: delivered.messageID });
    },
  });
}
