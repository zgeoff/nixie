import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { listNotesInput } from '../inputs/note-id-input.ts';
import { readMatchingSummaries } from '../reads/read-matching-summaries.ts';
import type { NotebookContext } from '../types.ts';
import { noteSummarySchema } from '../views/note-view-schema.ts';
import { pickNoteSources } from '../views/pick-note-sources.ts';

export function buildListNotes(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_list',
    description:
      'Lists your notes, the most recently edited first, each with its ID, title, tags and ' +
      'version. Use it to see what the notebook holds. To search, use notebook_find.',
    input: listNotesInput,
    output: z.array(noteSummarySchema),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'List notes', fields: [] }),
    isPrivate: (_input, output) => output.some((summary) => summary.isPrivate),
    sources: (output, touched) =>
      pickNoteSources(
        touched,
        output.map((summary) => summary.noteID),
      ),
    apply: async (tx, input) => {
      const output = await readMatchingSummaries(
        tx,
        input,
        context.isAssistant(tx.action.actor.id),
      );

      return done(output);
    },
  });
}
