import type { ApplyTx, ReadTx, SubjectID } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { collectEditIssues } from '../inputs/checks/collect-edit-issues.ts';
import type { EditNoteInput } from '../inputs/note-id-input.ts';
import { editNoteInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import { readVersionContent } from '../reads/read-version-content.ts';
import { readVersionSeq } from '../reads/read-version-seq.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NoteContent, NoteRow, NotebookContext, NotebookScope } from '../types.ts';
import { noteIDSchema } from '../views/note-view-schema.ts';
import { toNoteID } from '../views/to-note-id.ts';
import { describeEdit } from './describe/describe-edit.ts';
import { toNoteContent } from './to-note-content.ts';

const editOutput = z.strictObject({
  kind: z.literal('edited'),
  noteID: noteIDSchema,
  version: z.int(),
});

const editRefusal = z.discriminatedUnion('kind', [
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
      "Edits a note as a new version, and keeps every older one, which notebook_versions shows. Use it to correct, extend or retitle a note you read. Give at least one of title, body, tags and isPrivate; a field you leave out stays as it is. A retired note can't be edited.",
    input: editNoteInput,
    content: ['title', 'body', 'tags'],
    output: editOutput,
    refusal: editRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with(
          { kind: 'stale' },
          (stale) =>
            `The note is now at version ${stale.version}, so nothing changed. Read it again with notebook_read before you edit it.`,
        )
        .with({ kind: 'unchanged' }, () => 'The note says that already, so nothing was edited.')
        .with({ kind: 'retired' }, () => 'The note is retired, so it takes no edit.')
        .with(
          { kind: 'not-found' },
          () => 'No note has that ID. Find it with notebook_find or notebook_list.',
        )
        .exhaustive(),
    check: async (input, tx) => {
      const issues = collectEditIssues(input);

      if (issues.length > 0) {
        return issues;
      }

      const found = await readEditable(tx, input, context.isAssistant(tx.action.actor.id));

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: (input, tx) => describeEdit(tx, input),

    // An edit never says whether its note is private, so it counts unless it makes the note public.
    // The kernel counts a refused one too, so the owner can't tell a changed private note from a
    // missing one.
    isPrivate: (input) => input.isPrivate !== false,
    apply: (tx, input) => writeEdit(tx, input, context.isAssistant(tx.action.actor.id)),
  });
}

type Editable =
  | {
      readonly kind: 'found';
      readonly row: NoteRow;
      readonly noteID: SubjectID<'notebook.note'>;
      readonly next: NoteContent;
    }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof editRefusal> };

// The note as it stands, or why the edit can't change it.
async function readEditable(
  tx: ReadTx<NotebookScope>,
  input: EditNoteInput,
  isAssistant: boolean,
): Promise<Editable> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined || row.state === 'forgotten' || row.contentEvent === null) {
    return refuse({ kind: 'not-found' });
  }

  const noteID = toNoteID(row.noteID);

  // Opened before any outcome, so a refused edit names the note as read too, and forgetting the
  // note erases the edit's record with the words it carried.
  const current = await readVersionContent(tx, row.contentEvent);

  if (row.state === 'retired') {
    return refuse({ kind: 'retired', noteID });
  }

  if (input.version !== undefined && input.version !== row.version) {
    return refuse({ kind: 'stale', noteID, version: row.version });
  }

  const next = buildEdited(input, current);

  return isSameContent(current, next)
    ? refuse({ kind: 'unchanged', noteID, version: row.version })
    : { kind: 'found', row, noteID, next };
}

// Only the fields the edit sends are normalised, so an imported note keeps the rest as written.
function buildEdited(input: EditNoteInput, current: NoteContent): NoteContent {
  const normalised = toNoteContent({
    title: input.title ?? current.title,
    body: input.body ?? current.body,
    tags: input.tags ?? current.tags,
    isPrivate: input.isPrivate ?? current.isPrivate,
  });

  return {
    title: input.title === undefined ? current.title : normalised.title,
    body: input.body === undefined ? current.body : normalised.body,
    tags: input.tags === undefined ? current.tags : normalised.tags,
    isPrivate: normalised.isPrivate,
  };
}

function isSameContent(current: NoteContent, next: NoteContent): boolean {
  return (
    current.title === next.title &&
    current.body === next.body &&
    current.isPrivate === next.isPrivate &&
    current.tags.length === next.tags.length &&
    current.tags.every((tag, index) => tag === next.tags[index])
  );
}

async function writeEdit(
  tx: ApplyTx<NotebookScope, never>,
  input: EditNoteInput,
  isAssistant: boolean,
) {
  const found = await readEditable(tx, input, isAssistant);

  if (found.kind === 'refused') {
    return found;
  }

  const row = found.row;
  const noteID = found.noteID;

  // An edit sent with no version applies to the version that stood when its call started, so it
  // never publishes words written since.
  if (
    input.version === undefined &&
    (await readVersionSeq(tx, row.noteID, row.version)) > tx.action.startedSeq
  ) {
    return refuse({ kind: 'stale', noteID, version: row.version });
  }

  const edited = await NOTEBOOK_NOTES.edit(
    tx,
    { type: NOTE_SUBJECT_TYPE, id: row.noteID },
    { base: row.version, body: found.next },
  );

  invariant(edited.kind === 'applied', `the edit of note ${row.noteID} ended ${edited.kind}`);

  await tx.withdrawQuestions({ type: NOTE_SUBJECT_TYPE, id: row.noteID });

  return done({ kind: 'edited', noteID, version: edited.item.version });
}
