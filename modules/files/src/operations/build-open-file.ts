import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE, READS_FILES } from '../constants.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import { readOpenFile } from '../state/read-open-file.ts';
import type { FilesScope } from '../types.ts';
import { describeFileRefusal, fileRefusal } from './file-refusal.ts';

// An ID and no file field, so a file that is gone gets this operation's own answer.
const openInput = z.object({ file: field.id(FILE_SUBJECT_TYPE) });
const openOutput = z.object({ name: z.string(), mediaType: z.string(), bytes: z.int() });

type OpenOperation = Operation<
  FilesScope,
  z.infer<typeof openInput>,
  z.infer<typeof openOutput>,
  z.infer<typeof fileRefusal>
>;

// Decides whether whoever asks may have the file. The web route then sends its bytes.
export function buildOpenFile(openRules: OpenRules): OpenOperation {
  return {
    description: 'Opens a file for whoever asks.',
    input: openInput,
    output: openOutput,
    refusal: fileRefusal,
    describeRefusal: describeFileRefusal,
    impact: () => READS_FILES,
    describe: () => ({ sentence: 'Open a file', fields: [] }),
    apply: async (tx, input) => {
      const saved = await readOpenFile(tx, openRules, input.file, {
        kind: 'action',
        action: tx.action,
      });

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
