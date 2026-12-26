import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { tellNewDisk } from '../session/tell-new-disk.ts';
import { writeOpened } from '../state/write-opened.ts';
import { DISK_NOTE, shellInput } from './shell-input.ts';

const DESCRIPTION =
  'Writes a text file on your computer, and returns its size in bytes. It makes any missing folder. Use it to put a script, a note or data there for a command. It replaces a file at the same path and keeps no copy. A command that still waits for an approval is refused after it, so ask for that again.';

export function buildWriteFile(plan: ActPlan) {
  return buildActOperation({
    description: `${DESCRIPTION}${DISK_NOTE}`,
    input: z.strictObject({
      path: shellInput.path,
      text: z.string().max(5_000_000).describe('The whole text of the file, or "" to empty it.'),
    }),
    output: z.object({
      path: z.string(),
      bytes: z.int(),
      isNewDisk: z.literal(true).optional(),
    }),
    effects: ['computer.write-file'],
    pins: { text: 'any' },
    content: ['text'],
    opens: 'own',
    whileHeld: 'refused',
    changesFiles: true,
    reach: () =>
      Promise.resolve({ hosts: [], changesData: true, effects: ['computer.write-file'] }),
    describe: (asked) => ({
      sentence: 'Write a file on the computer, in place of any that is there',
      fields: [
        { label: 'File', value: asked.path },
        { label: 'Text', value: asked.text, edit: { path: ['text'], kind: 'text' as const } },
      ],
      approveLabel: 'Write file',
    }),
    attempt: async (context, asked) => {
      const written = await runDeskAsk(plan.desktop, context, {
        ask: { kind: 'write-file', path: asked.path, text: asked.text },
        opens: 'own',
        answers: 'done',
      });

      return written.kind === 'refused' ? written : { kind: 'acted', value: written };
    },
    write: async (tx, written) => {
      await writeOpened(tx, { ...written.by, isNewDisk: written.value.isNewDisk });

      return {
        path: written.input.path,
        bytes: new TextEncoder().encode(written.input.text).length,
        ...tellNewDisk(tx, plan.desktop.run),
      };
    },
  });
}
