import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE, READS_FILES } from '../constants.ts';
import { readSavedFile } from '../state/read-saved-file.ts';
import type { FilesScope } from '../types.ts';
import { describeFileRefusal, fileRefusal } from './file-refusal.ts';

// An ID and no file field, so a file that is gone gets this operation's own answer.
const openInput = z.object({
  file: field
    .id(FILE_SUBJECT_TYPE)
    .describe(
      'The ID of a saved file, such as fle_3k9a. Use the ID from a message or from files_list.',
    ),
});

const openOutput = z.object({ name: z.string(), mediaType: z.string(), bytes: z.int() });

type OpenOperation = Operation<
  FilesScope,
  z.infer<typeof openInput>,
  z.infer<typeof openOutput>,
  z.infer<typeof fileRefusal>
>;

// Decides whether whoever asks may have the file. The web route then sends its bytes.
export function buildOpenFile(): OpenOperation {
  return {
    description:
      'Returns the name, media type and size of a saved file. Use it to check what a file holds before you work with it. To see a picture, pass the same file ID to files_look.',
    input: openInput,
    output: openOutput,
    refusal: fileRefusal,
    describeRefusal: describeFileRefusal,
    impact: () => READS_FILES,
    describe: () => ({ sentence: 'Open a file', fields: [] }),
    apply: async (tx, input) => {
      const saved = await readSavedFile(tx, input.file);

      if (saved?.kind !== 'saved') {
        return refuse({ kind: saved === null ? ('no-file' as const) : ('damaged' as const) });
      }

      return done({
        name: saved.info.name,
        mediaType: saved.info.mediaType,
        bytes: saved.info.bytes,
      });
    },
  };
}
