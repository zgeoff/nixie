import type { Files } from '@heynixie/files';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { KEEPS_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { sendFileInput } from '../inputs/send-file-input.ts';
import { describeUnreadable } from '../run/describe-unreadable.ts';
import type { CodeScope, DeliverFile } from '../types.ts';
import { codeRefused } from './code-refused.ts';

const sendFileOutput = z.object({ kind: z.literal('sent'), file: field.file() });

export interface SendFilePlan {
  readonly deliver: DeliverFile;
  readonly files: Pick<Files, 'readBytes'>;
}

type ReadSent = { readonly kind: 'read' } | z.infer<typeof codeRefused>;

// Hands the receiver a message that holds a file the caller may open, once its bytes read whole. A
// file a code run wrote is sent as a copy of that run, so forgetting the run erases the message; any
// other file is the message's own source.
export function buildSendFile(
  plan: SendFilePlan,
): Operation<
  CodeScope,
  z.infer<typeof sendFileInput>,
  z.infer<typeof sendFileOutput>,
  z.infer<typeof codeRefused>,
  ReadSent
> {
  return {
    description:
      'Shows {{ owner.name }} a file under your reply: an image inline, and any other file as a ' +
      'download. Use it to hand over a file that a tool saved in this conversation. Send one file ' +
      'per call. It sends nothing outside nixie, and it refuses a forgotten file.',
    toolName: 'file_send',
    input: sendFileInput,
    output: sendFileOutput,
    refusal: codeRefused,
    impact: () => KEEPS_RUN,
    describe: (input) => {
      const caption = input.caption ?? '';

      return {
        sentence: 'Send a file into the conversation',
        fields: [
          { label: 'File', file: { type: FILE_SUBJECT_TYPE, id: input.file } },
          ...(caption.trim() === '' ? [] : [{ label: 'Caption', value: caption }]),
        ],
        approveLabel: 'Send file',
      };
    },
    prepare: async (input, context) => {
      const read = await plan.files.readBytes(context, input.file);

      return read.kind === 'read'
        ? { kind: 'read' }
        : { kind: 'refused', message: describeUnreadable(input.file, read.kind) };
    },
    apply: async (tx, input, prepared) => {
      if (prepared.kind === 'refused') {
        return refuse(prepared);
      }

      const output = await tx.db
        .selectFrom('code_outputs')
        .select('run_id')
        .where('file_id', '=', input.file)
        .executeTakeFirst();

      const source =
        output === undefined
          ? { type: FILE_SUBJECT_TYPE, id: input.file }
          : { type: RUN_SUBJECT_TYPE, id: output.run_id };

      const received = await plan.deliver(tx.wired, {
        key: `file-sent/${tx.newID()}`,
        text: input.caption ?? '',
        source,
        files: [input.file],
        giver: { actor: tx.action.actor, cause: tx.action.cause },
      });

      if (received.kind === 'wait') {
        return refuse({
          kind: 'refused',
          message: `The conversation did not take the file, so nixie sent nothing: ${received.reason}. Call again later to send it.`,
        } as const);
      }

      return done({ kind: 'sent', file: input.file } as const);
    },
  };
}
