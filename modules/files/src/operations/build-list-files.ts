import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE, READS_FILES } from '../constants.ts';
import { readFilePage } from '../state/read-file-page.ts';
import type { FilesScope } from '../types.ts';

const listInput = z.object({
  kind: z
    .enum(['image', 'other'])
    .optional()
    .describe('Choose image for pictures you can view, or other for the rest. Omit to list both.'),
  feature: z
    .string()
    .optional()
    .describe(
      'The feature that saved the files, such as code. Omit to list files from any feature.',
    ),
  file: field
    .id(FILE_SUBJECT_TYPE)
    .optional()
    .describe('A file ID such as fle_3k9a. Use it to check one file or omit it to list files.'),
  limit: z.int().min(1).max(100).describe('How many files to return, from 1 to 100.'),
  after: z
    .int()
    .optional()
    .describe('The next value from the previous page. Omit for the first page.'),
});

const listedFile = z.object({
  file: field.file(),
  name: z.string().nullable(),
  mediaType: z.string(),
  bytes: z.int(),
  durationMs: z.int().nullable(),
  savedAtMs: field.time(),
  feature: z.string(),
  threadID: z.string().nullable(),
  madeWith: z.object({ type: z.string(), id: z.string() }).nullable(),
});

const listOutput = z.object({ files: z.array(listedFile), next: z.int().nullable() });

type ListOperation = Operation<FilesScope, z.infer<typeof listInput>, z.infer<typeof listOutput>>;

export function buildListFiles(): ListOperation {
  return {
    description:
      'Lists the files that features saved, the last saved first, each with its name, type and ' +
      'size, when it was saved and what it was made with. Pass the next of a page as after for the ' +
      'page that follows. It leaves out uploads and files whose record is damaged, unless you pass ' +
      'file. A damaged one then has no name.',
    input: listInput,
    output: listOutput,
    impact: () => READS_FILES,
    describe: () => ({ sentence: 'List files', fields: [] }),
    apply: async (tx, input) => {
      const page = await readFilePage(tx, input);

      return done({ files: [...page.files], next: page.next });
    },
  };
}
