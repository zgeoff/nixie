import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import type { NoteLine } from '../../cards/build-note-lines.ts';
import { readCardNote } from '../../cards/read-card-note.ts';
import { buildChangedChecklist } from '../../checklist/build-changed-checklist.ts';
import { CHANGES_NOTES, NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { readVersionFacts } from '../../edits/read-version-facts.ts';
import type { ChecklistChange } from '../../inputs/checklist-change.ts';
import { editChecklistInput } from '../../inputs/edit-checklist-input.ts';
import type { EditChecklistInput } from '../../inputs/edit-checklist-input.ts';
import { getNoteText } from '../../notes/get-note-text.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { readNoteContent } from '../../reads/read-note-contents.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type {
  ChecklistItem,
  NoteContent,
  NoteRow,
  NotebookParts,
  NotebookScope,
} from '../../types.ts';

const editChecklistOutput = z.strictObject({
  version: z.int(),

  // the numbers of the new items, in the order they were added
  added: z.array(z.int()),
  isPrivate: z.boolean(),
});

const editChecklistRefusal = z.union([
  noteRefusals.notFound,
  noteRefusals.damaged,
  noteRefusals.stale,
  noteRefusals.notChecklist,
  noteRefusals.noItem,
  noteRefusals.unchanged,
  noteRefusals.tooLong,
]);

type EditChecklistRefusal = z.infer<typeof editChecklistRefusal>;

export function buildEditChecklist(
  parts: NotebookParts,
): Operation<
  NotebookScope,
  EditChecklistInput,
  z.infer<typeof editChecklistOutput>,
  EditChecklistRefusal
> {
  return {
    description:
      'Changes the items of a checklist: adds them, checks and unchecks them, edits them, or moves them to a section. It returns the new version and the numbers of the items it added. An item keeps its number for good and is never removed, so check one that is done or no longer needed. Read the note first with notebook_read, and pass its version. When one change is wrong, none is made. To change the title or the tags, use notebook_edit.',
    input: editChecklistInput,
    content: ['changes'],
    output: editChecklistOutput,
    refusal: editChecklistRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const changed = await readChanged(tx, parts, input);

      return changed.kind === 'refused' ? changed : undefined;
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, input.noteID);

      const isPrivate = note?.row.isPrivate !== false;
      const items = note?.content?.checklist ?? [];

      return {
        sentence: isPrivate ? 'Change a private checklist' : 'Change a checklist',
        fields: buildNoteLines(
          [
            { label: 'Note', value: note?.title ?? 'gone' },
            ...input.changes.map((change, index) => buildChangeLine(change, index, items)),
          ],
          isPrivate,
        ),
        approveLabel: 'Change checklist',
        basis: String(note?.row.version ?? 0),
      };
    },
    isPrivate: (_input, output) => output.isPrivate,
    apply: async (tx, input) => {
      const changed = await readChanged(tx, parts, input);

      if (changed.kind === 'refused') {
        return changed;
      }

      const note = { type: NOTE_SUBJECT_TYPE, id: input.noteID } as const;

      const written = await NOTEBOOK_NOTES.edit(
        tx,
        note,
        { base: changed.row.version, body: changed.content },
        { clear: await readVersionFacts(tx.wired, parts, tx.action, changed.content) },
      );

      invariant(written.kind === 'applied', () => `a checked edit lands, got ${written.kind}`);

      await tx.withdrawQuestions(note);

      return done({
        version: written.item.version,
        added: [...changed.added],
        isPrivate: changed.row.isPrivate,
      });
    },
  };
}

type Changed =
  | {
      readonly kind: 'changed';
      readonly row: NoteRow;
      readonly content: NoteContent;
      readonly added: readonly number[];
    }
  | { readonly kind: 'refused'; readonly refusal: EditChecklistRefusal };

async function readChanged(
  tx: ReadTx<NotebookScope>,
  parts: Pick<NotebookParts, 'noteChars'>,
  input: EditChecklistInput,
): Promise<Changed> {
  const row = await readNoteRow(tx, input.noteID);

  if (row === null) {
    return refuse({ kind: 'not-found' });
  }

  const content = await readNoteContent(tx, row.noteID);

  if (content === null) {
    return refuse({ kind: 'damaged' });
  }

  if (input.version !== row.version) {
    return refuse({ kind: 'stale', version: row.version });
  }

  if (content.checklist === null) {
    return refuse({ kind: 'not-checklist' });
  }

  const changed = buildChangedChecklist(content.checklist, input.changes);

  if (changed.kind === 'no-item') {
    return refuse(changed);
  }

  if (JSON.stringify(changed.items) === JSON.stringify(content.checklist)) {
    return refuse({ kind: 'unchanged' });
  }

  const next: NoteContent = {
    ...content,
    checklist: [...changed.items],
    retire: row.retireAtMs === null ? null : content.retire,
  };

  return getNoteText(next).length > parts.noteChars
    ? refuse({ kind: 'too-long', maxChars: parts.noteChars })
    : { kind: 'changed', row, content: next, added: changed.added };
}

function buildChangeLine(
  change: ChecklistChange,
  index: number,
  items: readonly ChecklistItem[],
): NoteLine {
  const place = ` (${String(index + 1)})`;
  const getName = (number: number) => items[number - 1]?.text ?? `item ${String(number)}`;

  return match(change)
    .returnType<NoteLine>()
    .when(
      (add) => 'add' in add,
      (add) => ({
        label: `Add${place}`,
        value: [
          add.add,
          ...(add.detail === undefined ? [] : [add.detail]),
          ...(add.section === undefined ? [] : [`Section: ${add.section}`]),
        ].join('\n'),
        path: ['changes', index, 'add'],
      }),
    )
    .when(
      (check) => 'check' in check,
      (check) => ({ label: `Check${place}`, value: getName(check.check) }),
    )
    .when(
      (uncheck) => 'uncheck' in uncheck,
      (uncheck) => ({ label: `Uncheck${place}`, value: getName(uncheck.uncheck) }),
    )
    .when(
      (move) => 'move' in move,
      (move) => ({
        label: `Move${place}`,
        value: `${getName(move.move)}\nSection: ${move.section ?? 'none'}`,
      }),
    )
    .otherwise((edit) => ({
      label: `Change${place}`,
      value: [
        getName(edit.edit),
        ...(edit.text === undefined ? [] : [`New text: ${edit.text}`]),
        ...(edit.detail === undefined ? [] : [`Detail: ${edit.detail ?? 'none'}`]),
      ].join('\n'),
    }));
}
