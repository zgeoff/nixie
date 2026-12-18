import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { BYTES_SUBJECT_TYPE, FILE_SUBJECT_TYPE } from '../constants.ts';
import { probeCanOpen } from '../state/probe-can-open.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import type { FilesScope } from '../types.ts';

const forgetInput = z.object({ file: field.file() });
const forgetRefusal = z.object({ kind: z.literal('no-file') });

type ForgetOperation = Operation<
  FilesScope,
  z.infer<typeof forgetInput>,
  null,
  z.infer<typeof forgetRefusal>
>;

// Forgets one file alone. The message or result that names it stays, and says that the file is gone.
export function buildForgetFile(openRules: OpenRules): ForgetOperation {
  return {
    description: 'Forgets a file for good, and leaves the message it came with.',
    input: forgetInput,
    output: z.null(),
    refusal: forgetRefusal,
    describeRefusal: () => 'The file is gone already.',
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Forget a file',
      fields: [{ label: 'File', file: { type: FILE_SUBJECT_TYPE, id: input.file } }],
    }),
    apply: async (tx, input) => {
      const canOpen = await probeCanOpen(tx, openRules, input.file, {
        kind: 'action',
        action: tx.action,
      });

      const row = await tx.db
        .selectFrom('files_files')
        .select('state')
        .where('file_id', '=', input.file)
        .executeTakeFirst();

      if (!canOpen || row?.state !== 'kept') {
        return refuse({ kind: 'no-file' as const });
      }

      await tx.forget({ type: FILE_SUBJECT_TYPE, id: input.file });

      // The upload that brought it is known by this one.
      await tx.forget({ type: BYTES_SUBJECT_TYPE, id: input.file });

      return done(null);
    },
  };
}
