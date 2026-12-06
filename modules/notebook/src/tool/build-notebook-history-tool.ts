import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildRefusal } from '../note/note-refusal';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const outputSchema = z.strictObject({
  note: z.string().exactOptional(),
  versions: z.array(z.unknown()).exactOptional(),
  next: z.string().nullable().exactOptional(),
  ...refusalOutput,
});

export function buildNotebookHistoryTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.read_history',
    description:
      'Lists the versions of a note, newest first, 50 a page, each with its time, who wrote ' +
      'it, the model that wrote it and its length in characters. Use it to see how a note ' +
      'changed, or to find the version to read with notebook.read. When next is not null, ' +
      'older versions are left.',
    input: z.strictObject({
      note: noteIDInput,
      after: z
        .string()
        .regex(/^[0-9]{1,9}$/u)
        .exactOptional()
        .describe(
          "The page before's next value, such as 51, to list the versions older than it. " +
            'Leave it out for the newest page.',
        ),
    }),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        note: ownerData,
        versions: ownerData,
        next: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const after = input.after === undefined ? null : Number(input.after);

      const history = await readStore().readHistory(input.note, after);

      if (history.status === 'unknown') {
        return {
          status: 'ok',
          ...refuseNote(buildRefusal('UNKNOWN_NOTE', `no note has the ID ${input.note}`)),
        };
      }

      return {
        status: 'ok',
        result: {
          note: history.note,
          versions: history.versions.map((version) => ({ ...version })),
          next: history.next,
        },
        record: { note: history.note },
      };
    },
  });
}
