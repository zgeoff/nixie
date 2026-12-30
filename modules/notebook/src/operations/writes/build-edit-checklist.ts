import { done, refuse } from '@heynixie/kernel';
import type { Actor, Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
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
import { countNoteCharacters } from '../../notes/count-note-characters.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readNote } from '../../reads/read-note.ts';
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
});

const editChecklistRefusal = z.union([
  noteRefusals.notFound,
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
      'Edits a checklist and returns the new version and the numbers of any items you added. Use it to add, check, uncheck, edit, move or remove items. Removing an item leaves the other numbers as they are. Read the checklist first with notebook_read and pass its version. When one change fails, none is made. To change the title or tags, use notebook_edit.',
    input: editChecklistInput,
    content: ['changes'],
    output: editChecklistOutput,
    refusal: editChecklistRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const changed = await readChanged(tx, parts, { actor: tx.action.actor, input });

      return changed.kind === 'refused' ? changed : undefined;
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, parts, input.noteID);

      const isPrivate = note?.row.isPrivate === true;
      const items = note?.content?.checklist ?? [];

      return {
        sentence: isPrivate ? 'Change a checklist of your own' : 'Change a checklist',
        fields: buildNoteLines([
          { label: 'Note', value: note?.title ?? 'gone' },
          ...input.changes.flatMap((change, index) => collectChangeLines(change, index, items)),
        ]),
        approveLabel: 'Change checklist',
      };
    },
    apply: async (tx, input) => {
      const changed = await readChanged(tx, parts, { actor: tx.action.actor, input });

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

      return done({ version: written.item.version, added: [...changed.added] });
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

interface Changing {
  readonly actor: Pick<Actor, 'id'>;
  readonly input: EditChecklistInput;
}

async function readChanged(
  tx: ReadTx<NotebookScope>,
  parts: Pick<NotebookParts, 'noteChars' | 'agents'>,
  changing: Changing,
): Promise<Changed> {
  const actor = changing.actor;
  const input = changing.input;

  const asker = await readAsker(tx, parts, actor);
  const note = await readNote(tx, input.noteID, asker);

  if (note === null) {
    return refuse({ kind: 'not-found' });
  }

  const row = note.row;
  const content = note.content;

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

  return countNoteCharacters(next) > parts.noteChars
    ? refuse({ kind: 'too-long', maxChars: parts.noteChars })
    : { kind: 'changed', row, content: next, added: changed.added };
}

// A line that the user can edit holds one field, because the edit replaces that field whole.
function collectChangeLines(
  change: ChecklistChange,
  index: number,
  items: readonly ChecklistItem[],
): readonly NoteLine[] {
  const place = ` (${String(index + 1)})`;
  const getName = (number: number) => items[number - 1]?.text ?? `item ${String(number)}`;

  return match(change)
    .returnType<readonly NoteLine[]>()
    .with({ add: P.string }, (add) => [
      { label: `Add${place}`, value: add.add, path: ['changes', index, 'add'] },
      ...(add.detail === undefined
        ? []
        : [{ label: `Detail${place}`, value: add.detail, path: ['changes', index, 'detail'] }]),
      ...(add.section === undefined
        ? []
        : [{ label: `Section${place}`, value: add.section, path: ['changes', index, 'section'] }]),
    ])
    .with({ check: P.number }, (check) => [{ label: `Check${place}`, value: getName(check.check) }])
    .with({ remove: P.number }, (remove) => [
      { label: `Remove${place}`, value: getName(remove.remove) },
    ])
    .with({ uncheck: P.number }, (uncheck) => [
      { label: `Uncheck${place}`, value: getName(uncheck.uncheck) },
    ])
    .with({ move: P.number }, (move) => [
      {
        label: `Move${place}`,
        value: `${getName(move.move)}\nSection: ${move.section ?? 'none'}`,
      },
    ])
    .with({ edit: P.number }, (edit) => [
      {
        label: `Change${place}`,
        value: [
          getName(edit.edit),
          ...(edit.text === undefined ? [] : [`New text: ${edit.text}`]),
          ...(edit.detail === undefined ? [] : [`Detail: ${edit.detail ?? 'none'}`]),
        ].join('\n'),
      },
    ])
    .exhaustive();
}
