import type { ApplyTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { collectEditIssues } from '../inputs/checks/collect-edit-issues.ts';
import type { EditNoteInput } from '../inputs/note-id-input.ts';
import { editNoteInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import { readVersionContent } from '../reads/read-version-content.ts';
import { readVersionSeq } from '../reads/read-version-seq.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import { noteIDSchema } from '../views/note-view-schema.ts';
import { toNoteID } from '../views/to-note-id.ts';
import { describeEdit } from './describe/describe-edit.ts';
import { toNoteContent } from './to-note-content.ts';

const editOutput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('edited'), noteID: noteIDSchema, version: z.int() }),
  z.strictObject({ kind: z.literal('unchanged'), noteID: noteIDSchema, version: z.int() }),
  z.strictObject({ kind: z.literal('stale'), noteID: noteIDSchema, version: z.int() }),
  z.strictObject({ kind: z.literal('retired'), noteID: noteIDSchema }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

// Each edit makes a new version that holds the note's whole content, so every past version reads
// on its own. An edit made from an older version, or that changes nothing, makes no version.
export function buildEditNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_edit',
    description:
      'Edits a note as a new version, and keeps every older version, which the owner can read. ' +
      'Use it to correct, extend or retitle a note you read. Pass the ' +
      'version you read, so an edit never overwrites a version you have not seen: an edit ' +
      'from an older version comes back stale with the current version, and changes nothing. ' +
      'A retired note cannot be edited.',
    input: editNoteInput,
    content: ['title', 'body', 'tags'],
    output: editOutput,
    check: (input) => collectEditIssues(input),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input, tx) => describeEdit(tx, input),

    // An edit never says whether its note is private, so it counts unless it makes the note public;
    // a refused one counts too, so the owner can't tell a changed private note from a missing one.
    isPrivate: (input, output) =>
      input.isPrivate !== false || (output.kind !== 'edited' && output.kind !== 'unchanged'),
    apply: async (tx, input) => {
      const output = await writeEdit(tx, input, context.isAssistant(tx.action.actor.id));

      return done(output);
    },
  });
}

type EditOutput = z.infer<typeof editOutput>;

async function writeEdit(
  tx: ApplyTx<NotebookScope, never>,
  input: EditNoteInput,
  isAssistant: boolean,
): Promise<EditOutput> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined || row.state === 'forgotten' || row.contentEventID === null) {
    return { kind: 'not-found' };
  }

  const noteID = toNoteID(row.noteID);

  // Opened before any outcome, so a refused edit names the note as read too, and forgetting the
  // note erases the edit's record with the words it carried.
  const current = await readVersionContent(tx, row.contentEventID);

  if (row.state === 'retired') {
    return { kind: 'retired', noteID };
  }

  // An edit sent with no version applies to the version that stood when its call started, so an
  // approval of a held edit never publishes words written while it waited.
  const isMovedOn =
    input.version === undefined
      ? (await readVersionSeq(tx, row.noteID, row.version)) > tx.action.startedSeq
      : input.version !== row.version;

  if (isMovedOn) {
    return { kind: 'stale', noteID, version: row.version };
  }

  const normalised = toNoteContent({
    title: input.title ?? current.title,
    body: input.body ?? current.body,
    tags: input.tags ?? current.tags,
    isPrivate: input.isPrivate ?? current.isPrivate,
  });

  // Only the fields the edit sends are normalised, so an imported note keeps the rest as written.
  const next = {
    title: input.title === undefined ? current.title : normalised.title,
    body: input.body === undefined ? current.body : normalised.body,
    tags: input.tags === undefined ? current.tags : normalised.tags,
    isPrivate: normalised.isPrivate,
  };

  const edited = await NOTEBOOK_NOTES.edit(
    tx,
    { type: 'notebook.note', id: row.noteID },
    { base: row.version, body: next },
  );

  if (edited.kind === 'applied') {
    return { kind: 'edited', noteID, version: edited.item.version };
  }

  if (edited.kind === 'unchanged') {
    return { kind: 'unchanged', noteID, version: edited.item.version };
  }

  if (edited.kind === 'stale') {
    return { kind: 'stale', noteID, version: edited.current };
  }

  throw new Error(`the edit of note ${row.noteID} ended ${edited.kind}`);
}
