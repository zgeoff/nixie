import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import { MAX_FILE_BYTES } from '../constants.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { writeOpened } from '../state/write-opened.ts';
import { toFileName } from './build-read-file.ts';
import { pickMediaType } from './pick-media-type.ts';
import { shellInput } from './shell-input.ts';

export function buildExportFile(plan: ActPlan) {
  return buildActOperation(plan.files, {
    description:
      'Copies a file of your computer out of it, and returns its fileID. Use it to hand {{ owner.name }} a file, such as a report that you built or downloaded: pass the fileID to files_send. The file on the computer stays, and one past 25 MiB is refused.',
    input: z.strictObject({ path: shellInput.path }),
    output: z.object({ fileID: field.file(), bytes: z.int() }),
    effects: ['computer.export-file'],
    opens: 'own',
    whileHeld: 'refused',
    checksFiles: true,
    reach: () =>
      Promise.resolve({ hosts: [], changesData: true, effects: ['computer.export-file'] }),
    describe: (asked) => ({
      sentence: 'Copy a file out of the computer, so it can be sent to you',
      fields: [{ label: 'File', value: asked.path }],
      approveLabel: 'Copy file',
    }),
    attempt: async (context, asked) => {
      const read = await runDeskAsk(plan.desktop, context, {
        ask: { kind: 'read-file', path: asked.path, maxBytes: MAX_FILE_BYTES },
        opens: 'own',
        answers: 'file',
      });

      if (read.kind === 'refused') {
        return read;
      }

      const name = toFileName(asked.path);
      const bytes = Uint8Array.fromBase64(read.reply.base64);

      const file = await plan.files.stage({ name, mediaType: pickMediaType(name), bytes }, context);

      return {
        kind: 'acted',
        value: { file, bytes: bytes.length, isNewDisk: read.isNewDisk },
      };
    },
    write: async (tx, written) => {
      const value = written.value;

      await writeOpened(tx, { ...written.by, isNewDisk: value.isNewDisk });

      await plan.files.save(tx.wired, value.file, {
        copies: [{ type: 'kernel.action', id: written.by.actionID }],
      });

      return { fileID: value.file.staged, bytes: value.bytes };
    },
  });
}
