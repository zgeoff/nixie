import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { checklistChange } from '../checklist/types';
import { buildNoteHidden } from './build-note-hidden';
import { buildNotebookCaller } from './build-notebook-caller';
import { makeInputRecorder } from './make-input-recorder';
import type { NotebookToolStore } from './notebook-tool-store';
import { noteIDInput, ownerData, refusalOutput } from './one-line-pattern';
import { refuseNote } from './refuse-note';

const added = z.array(wholeNumber()).exactOptional();

const inputSchema = z.strictObject({
  note: noteIDInput,
  version: wholeNumber().min(1).describe('The version you read with notebook.read, such as 2.'),
  changes: z
    .array(checklistChange)
    .min(1)
    .describe(
      'Apply in order, such as [{"add":"Book a table","section":"Dinner"},{"check":3}]. Move to section null to ungroup an item. Edit note to null to clear its detail.',
    ),
});

const outputSchema = z.strictObject({
  note: z.string().exactOptional(),
  version: wholeNumber().exactOptional(),
  added,
  currentVersion: wholeNumber().exactOptional(),
  ...refusalOutput,
});

export function buildNotebookEditChecklistTool(readStore: () => NotebookToolStore): ToolDefinition {
  return defineTool({
    name: 'notebook.edit_checklist',
    description:
      'Edits checklist items together and returns the new version and any added item numbers. Use it to add, check, uncheck, edit or move items. Use notebook.edit for the title, tags or retirement date. If any change fails, none apply.',
    input: inputSchema,
    output: outputSchema,
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['changes'],
      results: {
        note: ownerData,
        version: ownerData,
        added: ownerData,
        currentVersion: ownerData,
        refused: ownerData,
        message: ownerData,
      },
    },
    execution: 'direct',
    recordInput: makeInputRecorder(['changes']),
    run: async (call, context) => {
      const input = call.input;

      const edited = await readStore().edit(buildNotebookCaller(context), input.note, {
        version: input.version,
        checklistChanges: input.changes,
      });

      if (edited.status === 'refused') {
        return { status: 'ok', ...refuseNote(edited.refusal) };
      }

      const result = {
        note: edited.shortID,
        version: edited.version,
        added: [...(edited.added ?? [])],
      };

      return {
        status: 'ok',
        result,
        record: result,
        ...buildNoteHidden({ [edited.shortID]: edited.noteID }),
      };
    },
  });
}
