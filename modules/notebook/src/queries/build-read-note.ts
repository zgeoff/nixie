import type { ReadTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { noteIDInput } from '../inputs/note-id-input.ts';
import { readVisibleLinks } from '../reads/links/read-visible-links.ts';
import { readNoteContent } from '../reads/read-note-content.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import { forgottenNoteViewSchema, noteViewSchema } from '../views/note-view-schema.ts';
import { pickNoteSources } from '../views/pick-note-sources.ts';
import { toNoteID } from '../views/to-note-id.ts';

const readOutput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('found'),
    note: z.union([noteViewSchema, forgottenNoteViewSchema]),
  }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

export function buildReadNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_read',
    description:
      'Opens a note, and returns its title, tags, whole body and version, with the links to and from it. Use it before you edit or forget a note, because both take the version you read. To see how the note changed, use notebook_versions.',
    input: noteIDInput,
    output: readOutput,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read a note', fields: [] }),

    // A read is private when its note is, and when the note has any link: a link's reason may cite
    // a private note, and the read never says which linked note is private.
    isPrivate: (_input, output) =>
      output.kind === 'found' &&
      output.note.state !== 'forgotten' &&
      (output.note.isPrivate || output.note.links.length > 0 || output.note.linkedFrom.length > 0),
    sources: (output, touched) => pickNoteSources(touched, collectReadNoteIDs(output)),
    apply: async (tx, input) => {
      const output = await readNote(tx, input.noteID, context.isAssistant(tx.action.actor.id));

      return done(output);
    },
  });
}

type ReadOutput = z.infer<typeof readOutput>;

// The read note and the other note of each link, the notes whose words the result carries.
function collectReadNoteIDs(output: ReadOutput): string[] {
  if (output.kind === 'not-found') {
    return [];
  }

  const note = output.note;

  if (note.state === 'forgotten') {
    return [note.noteID];
  }

  return [
    note.noteID,
    ...note.links.map((link) => link.toNoteID),
    ...note.linkedFrom.map((link) => link.fromNoteID),
  ].filter((id) => id !== null);
}

async function readNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<ReadOutput> {
  const row = await readVisibleNote(tx, noteID, isAssistant);

  if (row === undefined) {
    return { kind: 'not-found' };
  }

  const content = await readNoteContent(tx, row);

  const base = { noteID: toNoteID(row.noteID), shortID: row.shortID, version: row.version };

  if (content === null || row.state === 'forgotten') {
    return {
      kind: 'found',
      note: {
        ...base,
        state: 'forgotten',
        createdAtMs: row.createdAtMs,
        editedAtMs: row.editedAtMs,
        forgottenAtMs: row.forgottenAtMs,
      },
    };
  }

  const visible = await readVisibleLinks(tx, row.noteID, isAssistant);

  return {
    kind: 'found',
    note: {
      ...base,
      state: row.state,
      title: content.title,
      body: content.body,
      tags: [...content.tags],
      isPrivate: row.isPrivate,
      createdAtMs: row.createdAtMs,
      editedAtMs: row.editedAtMs,
      retiredAtMs: row.retiredAtMs,
      links: [...visible.links],
      linkedFrom: [...visible.linkedFrom],
    },
  };
}
