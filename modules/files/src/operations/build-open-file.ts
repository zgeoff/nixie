import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { probeCanOpen } from '../state/probe-can-open.ts';
import type { OpenRules } from '../state/probe-can-open.ts';
import { readKeptFile } from '../state/read-kept-file.ts';
import type { FilesScope } from '../types.ts';

// An ID and no file field, so a file that is gone gets this operation's own answer.
const openInput = z.object({ file: field.id('files.file') });
const openOutput = z.object({ name: z.string(), mediaType: z.string(), bytes: z.int() });
const openRefusal = z.object({ kind: z.literal('no-file') });

type OpenOperation = Operation<
  FilesScope,
  z.infer<typeof openInput>,
  z.infer<typeof openOutput>,
  z.infer<typeof openRefusal>
>;

// Decides whether the session that asks may have the file. The web route then sends its bytes.
export function buildOpenFile(openRules: OpenRules): OpenOperation {
  return {
    description: 'Opens a file for the one who asks.',
    input: openInput,
    output: openOutput,
    refusal: openRefusal,
    describeRefusal: () => 'The file is gone.',
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Open a file', fields: [] }),
    apply: async (tx, input) => {
      const canOpen = await probeCanOpen(tx, openRules, input.file, {
        kind: 'action',
        action: tx.action,
      });

      const kept = canOpen ? await readKeptFile(tx, input.file) : null;

      return kept === null
        ? refuse({ kind: 'no-file' as const })
        : done({ name: kept.info.name, mediaType: kept.info.mediaType, bytes: kept.info.bytes });
    },
  };
}
