import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_SENDS } from '../constants.ts';
import type { CodeScope } from '../types.ts';

// Plain IDs and no file fields, because a call with a file field fails whole once one of its files is
// forgotten.
const readSentInput = z.strictObject({
  fileIDs: z.array(field.id(FILE_SUBJECT_TYPE)).max(100),
});

const readSentOutput = z.object({ sent: z.array(field.file()) });

// Which of these files the user was sent, in the order given.
export function buildReadSent(): Operation<
  CodeScope,
  z.infer<typeof readSentInput>,
  z.infer<typeof readSentOutput>
> {
  return {
    description: 'Tells which of these files {{ owner.name }} was sent. It leaves the others out.',
    input: readSentInput,
    output: readSentOutput,
    impact: () => READS_SENDS,
    describe: (input) => ({
      sentence: 'See which files were sent',
      fields: [{ label: 'Files', value: String(input.fileIDs.length) }],
    }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('code_sends')
        .select('file_id')
        .distinct()
        .where('file_id', 'in', [...input.fileIDs])
        .execute();

      const sent = new Set(rows.map((row) => row.file_id));

      return done({ sent: [...new Set(input.fileIDs)].filter((fileID) => sent.has(fileID)) });
    },
  };
}
