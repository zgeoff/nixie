import type { Files } from '@heynixie/files';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { Delivered, Threads } from '@heynixie/threads';
import { z } from 'zod';
import { CODE_KINDS, KEEPS_RUN, RUN_SUBJECT_TYPE, SEND_SUBJECT_TYPE } from '../constants.ts';
import { sendFileInput } from '../inputs/send-file-input.ts';
import { describeUnreadable } from '../run/describe-unreadable.ts';
import type { CodeScope } from '../types.ts';
import { codeRefused } from './code-refused.ts';
import type { fileSent } from './file-sent.ts';

const sendFileOutput = z.object({
  kind: z.literal('sent'),
  fileID: field.file(),
  name: field.outsideText(),
  bytes: z.int(),
  mediaType: z.string(),
});

export interface SendFilePlan {
  readonly deliver: Threads<{ readonly sent: typeof fileSent }>['deliver'];

  // The thread that shows the user the file.
  readonly threadID: string;
  readonly files: Pick<Files, 'readBytes'>;

  // Whether a program can run here, which decides if the description names code_run.
  readonly hasCode: boolean;
}

// Why a thread took no message.
const NOT_TAKEN: Readonly<Record<Exclude<Delivered['kind'], 'accepted'>, string>> = {
  ended: 'it has ended',
  unknown: 'it has not started',
  'no-file': 'you may not open this file',
  'too-many-files': 'a message takes fewer files',
};

type ReadSent =
  | ({ readonly kind: 'read' } & Pick<
      z.infer<typeof sendFileOutput>,
      'name' | 'bytes' | 'mediaType'
    >)
  | z.infer<typeof codeRefused>;

// Hands the user a message that holds a file the caller may open, once its bytes read whole. A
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
    description: `Shows {{ owner.name }} a file under your reply: an image inline, and any other file as a download. Use it to hand over a file${plan.hasCode ? ', such as a chart that code_run made' : ''}, because {{ owner.name }} sees no file until you send it. Send one file per call. In a task, also name the file's ID in your report, so the conversation can open it. It sends nothing outside nixie, and it refuses a forgotten file${plan.hasCode ? ' and the output that code_run printed' : ''}.`,
    toolName: 'files_send',
    input: sendFileInput,
    output: sendFileOutput,
    refusal: codeRefused,
    check: async (input, tx) => {
      const output = await tx.db
        .selectFrom('code_outputs')
        .select('is_stream')
        .where('file_id', '=', input.fileID)
        .executeTakeFirst();

      return output?.is_stream === 1
        ? {
            kind: 'refused',
            refusal: {
              kind: 'refused',
              message: `The file ${input.fileID} is the output of a code run, not a file it wrote. Send a file from its files list.`,
            },
          }
        : undefined;
    },
    impact: (input) => ({ ...KEEPS_RUN, uses: [{ type: FILE_SUBJECT_TYPE, id: input.fileID }] }),
    describe: (input) => {
      const caption = input.caption ?? '';

      return {
        sentence: 'Send a file into the conversation',
        fields: [
          { label: 'File', file: { type: FILE_SUBJECT_TYPE, id: input.fileID } },
          ...(caption.trim() === '' ? [] : [{ label: 'Caption', value: caption }]),
        ],
        approveLabel: 'Send file',
      };
    },
    prepare: async (input, context) => {
      const read = await plan.files.readBytes(context, input.fileID);

      return read.kind === 'read'
        ? {
            kind: 'read',
            name: read.file.name,
            bytes: read.file.bytes,
            mediaType: read.file.mediaType,
          }
        : { kind: 'refused', message: describeUnreadable(input.fileID, read.kind) };
    },
    apply: async (tx, input, prepared) => {
      if (prepared.kind === 'refused') {
        return refuse(prepared);
      }

      const output = await tx.db
        .selectFrom('code_outputs')
        .select('run_id')
        .where('file_id', '=', input.fileID)
        .executeTakeFirst();

      const source =
        output === undefined
          ? { type: FILE_SUBJECT_TYPE, id: input.fileID }
          : { type: RUN_SUBJECT_TYPE, id: output.run_id };

      const delivered = await plan.deliver(tx.wired, plan.threadID, 'sent', {
        key: `file-sent/${tx.newID()}`,
        value: { text: input.caption ?? '', fileIDs: [input.fileID] },
        copies: [source],
        wake: false,
        from: { action: tx.action },
      });

      if (delivered.kind !== 'accepted') {
        return refuse({
          kind: 'refused',
          message: `The conversation did not take the file, so nixie sent nothing: ${NOT_TAKEN[delivered.kind]}.`,
        } as const);
      }

      // It copies what the message copies, so a forget of the code run or the file takes the mark on
      // the Files page too.
      await tx.append({
        kind: CODE_KINDS.fileSent,
        subject: tx.newSubject(SEND_SUBJECT_TYPE),
        copies: [source],
        clear: { file: input.fileID },
        payload: {},
      });

      return done({
        kind: 'sent',
        fileID: input.fileID,
        name: prepared.name,
        bytes: prepared.bytes,
        mediaType: prepared.mediaType,
      } as const);
    },
  };
}
