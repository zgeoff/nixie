import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { collectFindIssues } from '../inputs/checks/collect-find-issues.ts';
import { findNotesInput } from '../inputs/note-id-input.ts';
import { readMatchingSummaries } from '../reads/read-matching-summaries.ts';
import type { NotebookContext } from '../types.ts';
import { noteSummarySchema } from '../views/note-view-schema.ts';
import { pickNoteSources } from '../views/pick-note-sources.ts';

export function buildFindNotes(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_find',
    description:
      'Finds notes whose title, body or tags hold the text, in any case, and returns each with ' +
      'its ID, title, tags and version, the most recently edited first. Use it to find a note ' +
      'before you read or edit it, and before you write one that may exist. To list notes ' +
      'without a search, use notebook_list.',
    input: findNotesInput,
    content: ['text', 'tag'],
    output: z.array(noteSummarySchema),
    check: (input) => collectFindIssues(input),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Find notes', fields: [] }),
    isPrivate: (_input, output) => output.some((summary) => summary.isPrivate),
    sources: (output, touched) =>
      pickNoteSources(
        touched,
        output.map((summary) => summary.noteID),
      ),
    apply: async (tx, input) => {
      const output = await readMatchingSummaries(
        tx,
        {
          ...input,
          text: input.text?.trim(),
          tag: input.tag?.trim().toLowerCase(),
        },
        context.isAssistant(tx.action.actor.id),
      );

      return done(output);
    },
  });
}
