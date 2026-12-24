import { done } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectContentIssues } from '../inputs/checks/collect-content-issues.ts';
import { writeNoteInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import type { NotebookContext } from '../types.ts';
import { noteIDSchema } from '../views/note-view-schema.ts';
import { pickNoteSources } from '../views/pick-note-sources.ts';
import { toNoteID } from '../views/to-note-id.ts';
import { describeWrite } from './describe/describe-write.ts';
import { toNoteContent } from './to-note-content.ts';

const writeOutput = z.strictObject({
  kind: z.literal('written'),
  noteID: noteIDSchema,
  version: z.literal(1),
});

export function buildWriteNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_write',
    description:
      'Writes a new note and returns its ID. You see a note only when you open it or find it, so give it a descriptive title and tags. Check notebook_find first when a note on this may exist, and extend that one with notebook_edit. To connect related notes, use notebook_link.',
    input: writeNoteInput,
    content: ['title', 'body', 'tags'],
    output: writeOutput,
    check: (input) => collectContentIssues(input),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => describeWrite(input),
    isPrivate: (input) => input.isPrivate === true,
    sources: (output, touched) => pickNoteSources(touched, [output.noteID]),
    apply: async (tx, input) => {
      const written = await NOTEBOOK_NOTES.write(tx, toNoteContent(input));

      invariant(written.kind === 'applied', `a new note was not written: ${written.kind}`);

      return done({
        kind: 'written' as const,
        noteID: toNoteID(written.item.item.id),
        version: 1 as const,
      });
    },
  });
}
