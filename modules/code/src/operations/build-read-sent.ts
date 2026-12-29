import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_SENT } from '../constants.ts';
import type { CodeScope } from '../types.ts';

// The IDs are plain, because a page asks about a file that a forget may have just taken, and an input
// marked as a file refuses the whole call over one that is gone.
const readSentInput = z.strictObject({
  fileIDs: z
    .array(field.id(FILE_SUBJECT_TYPE))
    .min(1)
    .max(100)
    .describe('The IDs of files to check.'),
});

const readSentOutput = z.object({ sent: z.array(field.id(FILE_SUBJECT_TYPE)) });

// Says which files the assistant sent to the user, so the Files page can mark them.
export function buildReadSent(): Operation<
  CodeScope,
  z.infer<typeof readSentInput>,
  z.infer<typeof readSentOutput>
> {
  return {
    description:
      'Returns the IDs of files sent to {{ owner.name }}, in the order you name them. A sent file stays in the result even after nixie forgets the file, until its last send is forgotten.',
    input: readSentInput,
    output: readSentOutput,
    impact: () => READS_SENT,
    describe: () => ({ sentence: 'Read which files were sent', fields: [] }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('code_sends')
        .select('file_id')
        .where('file_id', 'in', input.fileIDs)
        .execute();

      const sent = new Set(rows.map((row) => row.file_id));

      return done({ sent: input.fileIDs.filter((fileID) => sent.has(fileID)) });
    },
  };
}
