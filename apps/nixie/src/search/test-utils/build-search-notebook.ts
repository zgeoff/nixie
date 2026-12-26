import { defineFeature, done } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { z } from 'zod';
import { buildNotebookDeclarations } from './build-notebook-declarations.ts';

export type NotebookName = 'notes' | 'pins';

// A feature whose notes are searchable, with notes it writes, edits and forgets. A failing write
// appends its note, then throws, so its transaction rolls back.
export function buildSearchNotebook(name: NotebookName) {
  const kit = defineFeature()({
    name,
    subjects: { note: { shortIDPrefix: name === 'notes' ? 'nte' : 'pge', forget: 'plain' } },
    migrations: [],
    uses: { notes: search.use({ declarations: buildNotebookDeclarations(name) }) },
  });

  const noteRef = z.object({ type: z.literal(`${name}.note`), id: z.string() });

  const write = kit.operation({
    description: 'Writes a note.',
    content: ['text'],
    input: z.object({ text: z.string(), note: noteRef.optional(), fails: z.boolean().optional() }),
    output: z.object({ noteID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Write a note.', fields: [] }),
    apply: async (tx, input) => {
      const note = input.note ?? tx.newSubject(`${name}.note`);

      await tx.append({
        kind: `${name}.note-written`,
        subject: note,
        copies: [],
        payload: { text: input.text },
      });

      if (input.fails === true) {
        throw new Error('the pen ran dry');
      }

      return done({ noteID: note.id });
    },
  });

  const forget = kit.operation({
    description: 'Forgets a note.',
    input: z.object({ note: noteRef }),
    output: z.object({ erased: z.int() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Forget a note.', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const result = await tx.forget(input.note);

      return done({ erased: result.erasedEvents });
    },
  });

  const feature = kit.feature({
    operations: { [`${name}.write`]: write, [`${name}.forget`]: forget },
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: [`${name}.note-written`],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  return { feature, notes: kit.uses.notes };
}
