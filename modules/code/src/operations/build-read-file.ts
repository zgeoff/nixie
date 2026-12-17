import { done, meaning, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_FILE } from '../constants.ts';
import { readFileInput } from '../inputs/read-file-input.ts';
import { pickScope } from '../state/pick-scope.ts';
import { readStoredFile } from '../state/read-stored-file.ts';
import type { CodeScope } from '../types.ts';
import { damaged, notFound } from './code-refused.ts';

const readFileOutput = z.object({
  kind: z.literal('file'),
  name: meaning.outsideText(),
  mediaType: z.string(),

  // the file's bytes, base64
  content: z.string(),
});

const unreadable = z.union([notFound, damaged]);

// The bytes of a file in the caller's scope, or of one a task sent there, for a client to show.
export function buildReadFile(
  homeThreadID: string,
): Operation<
  CodeScope,
  z.infer<typeof readFileInput>,
  z.infer<typeof readFileOutput>,
  z.infer<typeof unreadable>
> {
  return {
    description:
      'Returns the bytes of a file that a code run wrote, or that a task sent to this conversation.',
    input: readFileInput,
    output: readFileOutput,
    refusal: unreadable,
    impact: () => READS_FILE,
    describe: (input) => ({
      sentence: 'Read a file a code run wrote',
      fields: [{ label: 'File', value: input.file }],
    }),
    apply: async (tx, input) => {
      const scope = pickScope(tx.action.cause, homeThreadID);

      const read = await readStoredFile(tx, scope, input.file, true);

      if (read.kind !== 'found') {
        return refuse(read);
      }

      return done({
        kind: 'file',
        name: read.stored.name,
        mediaType: read.stored.mediaType,
        content: Buffer.from(read.stored.content).toString('base64'),
      } as const);
    },
  };
}
