import type { Deliver } from '@heynixie/agent';
import { done, meaning, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_KINDS, FILE_SUBJECT_TYPE, KEEPS_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { sendFileInput } from '../inputs/send-file-input.ts';
import { pickScope } from '../state/pick-scope.ts';
import { readStoredFile } from '../state/read-stored-file.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CodeScope } from '../types.ts';
import { damaged, fileID, notFound, runID } from './code-refused.ts';

const sendFileOutput = z.object({
  kind: z.literal('sent'),
  run: runID,
  file: fileID,
  name: meaning.outsideText(),
  bytes: z.int(),
  mediaType: z.string(),
});

const unsent = z.union([notFound, damaged]);

export interface SendFilePlan {
  readonly deliver: Deliver;
  readonly homeThreadID: string;
}

// Hands the home thread a reference to a file of the caller's own scope. The send is the one way a
// task's file reaches it, and forgetting the run erases the send and the reference.
export function buildSendFile(
  plan: SendFilePlan,
): Operation<
  CodeScope,
  z.infer<typeof sendFileInput>,
  z.infer<typeof sendFileOutput>,
  z.infer<typeof unsent>
> {
  return {
    description:
      'Shows the owner a file that a code_run wrote here, under your reply: an image inline, and ' +
      'any other file as a download. Send one file per call. It sends nothing outside nixie.',
    toolName: 'code_send_file',
    input: sendFileInput,
    output: sendFileOutput,
    refusal: unsent,
    impact: () => KEEPS_RUN,
    describe: (input) => {
      const caption = input.caption ?? '';

      return {
        sentence: 'Send a file a code run wrote into the conversation',
        fields: [
          { label: 'File', value: input.file },
          ...(caption.trim() === '' ? [] : [{ label: 'Caption', value: caption }]),
        ],
        approveLabel: 'Send file',
      };
    },
    apply: async (tx, input) => {
      const scope = pickScope(tx.action.cause, plan.homeThreadID);

      const read = await readStoredFile(tx, scope, input.file, false);

      if (read.kind !== 'found') {
        return refuse(read);
      }

      const stored = read.stored;
      const run = { type: RUN_SUBJECT_TYPE, id: stored.run };

      const sent = await tx.append({
        kind: CODE_KINDS.fileSent,
        subject: { type: FILE_SUBJECT_TYPE, id: stored.file },
        references: [{ role: 'copies', target: run }],
        clear: { scope: plan.homeThreadID },
        payload: { name: stored.name, caption: input.caption ?? '' },
      });

      const file = {
        file: toSubjectID(FILE_SUBJECT_TYPE, stored.file),
        name: stored.name,
        bytes: stored.bytes,
        mediaType: stored.mediaType,
      };

      const received = await plan.deliver(tx.wired, {
        key: `code-file-sent/${sent.eventID}`,
        text: input.caption ?? '',
        source: run,
        file,
      });

      if (received.kind === 'wait') {
        throw new Error(`the conversation did not take the file: ${received.reason}`);
      }

      return done({
        kind: 'sent',
        run: toSubjectID(RUN_SUBJECT_TYPE, stored.run),
        ...file,
      } as const);
    },
  };
}
