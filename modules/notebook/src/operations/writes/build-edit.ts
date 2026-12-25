import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import type { NoteLine } from '../../cards/build-note-lines.ts';
import { collectTagLines } from '../../cards/collect-tag-lines.ts';
import { readCardNote } from '../../cards/read-card-note.ts';
import { readRetireLine } from '../../cards/read-retire-line.ts';
import { CHANGES_NOTES, NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { pickEditedContent } from '../../edits/pick-edited-content.ts';
import { readVersionFacts } from '../../edits/read-version-facts.ts';
import { editInput } from '../../inputs/edit-input.ts';
import type { EditInput } from '../../inputs/edit-input.ts';
import { findRetireIssue } from '../../inputs/find-retire-issue.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { readNoteContent } from '../../reads/read-note-contents.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { editRefusal } from '../../refusals/note-refusals.ts';
import type { EditRefusal } from '../../refusals/note-refusals.ts';
import { readRetireDate } from '../../retire/read-retire-date.ts';
import type { NoteContent, NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const editOutput = z.strictObject({
  version: z.int(),

  // whether the note was private before the edit or is now, so the words of the edit stay folded
  isPrivate: z.boolean(),
});

export function buildEdit(
  parts: NotebookParts,
): Operation<NotebookScope, EditInput, z.infer<typeof editOutput>, EditRefusal> {
  return {
    description:
      'Changes a note in your notebook, and returns its new version. Each edit makes a version, and the old ones stay readable. To change a few words, pass changes; to add at the end, append; to write the text anew, body. Read the note first with notebook_read and pass its version, unless all you do is append. A field you leave out stays as it is. For the items of a checklist, use notebook_edit_checklist. A retired note can be edited too, and stays retired.',
    input: editInput,
    content: ['body', 'changes', 'append', 'title', 'tags'],
    output: editOutput,
    refusal: editRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const issue = findRetireIssue(input);

      if (issue !== undefined) {
        return issue;
      }

      const edited = await readEdited(tx, parts, input);

      return edited.kind === 'refused' ? edited : undefined;
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, input.noteID);

      const isPrivate = note?.row.isPrivate !== false || input.isPrivate === true;

      const lines: readonly NoteLine[] = [
        { label: 'Note', value: note?.title ?? 'gone' },
        ...collectEditLines(input),
        ...(await readRetireLine(tx.wired, parts, input)),
      ];

      return {
        sentence: isPrivate ? 'Change a private note' : 'Change a note',
        fields: [...buildNoteLines(lines, isPrivate), ...collectPrivacyLines(input)],
        approveLabel: 'Change note',
        basis: String(note?.row.version ?? 0),
      };
    },
    isPrivate: (_input, output) => output.isPrivate,
    apply: async (tx, input) => {
      const edited = await readEdited(tx, parts, input);

      if (edited.kind === 'refused') {
        return edited;
      }

      const note = { type: NOTE_SUBJECT_TYPE, id: input.noteID } as const;

      const written = await NOTEBOOK_NOTES.edit(
        tx,
        note,
        { base: edited.row.version, body: edited.content },
        { clear: await readVersionFacts(tx.wired, parts, tx.action, edited.content) },
      );

      invariant(written.kind === 'applied', () => `a checked edit lands, got ${written.kind}`);

      await tx.withdrawQuestions(note);

      return done({
        version: written.item.version,
        isPrivate: edited.row.isPrivate || edited.content.isPrivate,
      });
    },
  };
}

type Edited =
  | { readonly kind: 'edited'; readonly row: NoteRow; readonly content: NoteContent }
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

async function readEdited(
  tx: ReadTx<NotebookScope>,
  parts: NotebookParts,
  input: EditInput,
): Promise<Edited> {
  const row = await readNoteRow(tx, input.noteID);

  if (row === null) {
    return refuse({ kind: 'not-found' });
  }

  const content = await readNoteContent(tx, row.noteID);

  if (content === null) {
    return refuse({ kind: 'damaged' });
  }

  const edited = pickEditedContent({
    row,
    content,
    input,
    retireAtMs: await readRetireDate(tx.wired, parts, input),
    maxChars: parts.noteChars,
    nowMs: tx.nowMs,
  });

  return edited.kind === 'refused' ? edited : { kind: 'edited', row, content: edited.content };
}

function collectEditLines(input: EditInput): readonly NoteLine[] {
  const changes = input.changes ?? [];

  return [
    ...(input.title === undefined
      ? []
      : [{ label: 'New title', value: input.title, path: ['title'] }]),
    ...(input.body === undefined ? [] : [{ label: 'New text', value: input.body, path: ['body'] }]),
    ...changes.flatMap((change, index) => {
      const place = changes.length === 1 ? '' : ` ${String(index + 1)}`;

      return [
        {
          label: change.all === true ? `Replace each${place}` : `Replace${place}`,
          value: change.find,
        },
        { label: `With${place}`, value: change.replace, path: ['changes', index, 'replace'] },
      ];
    }),
    ...(input.append === undefined
      ? []
      : [{ label: 'Add at the end', value: input.append, path: ['append'] }]),
    ...collectTagLines(input.tags),
  ];
}

// Whether a note becomes private is no word of the note, so the line always shows.
function collectPrivacyLines(input: EditInput) {
  return input.isPrivate === undefined
    ? []
    : [{ label: 'Private from now on', value: input.isPrivate ? 'yes' : 'no' }];
}
