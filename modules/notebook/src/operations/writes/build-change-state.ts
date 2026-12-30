import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import { readCardNote } from '../../cards/read-card-note.ts';
import { CHANGES_NOTES, NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { noteInput } from '../../inputs/note-input.ts';
import type { NoteInput } from '../../inputs/note-input.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readNote } from '../../reads/read-note.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const stateOutput = z.strictObject({ kind: z.enum(['retired', 'restored', 'unchanged']) });

const words = {
  retire: {
    description:
      'Retires a note that is done or out of date, so notebook_list and notebook_find leave it out. Its text, versions and links stay, and notebook_restore brings it back. To retire a note by itself on a date, pass retireAt or retireOn to notebook_edit.',
    sentence: 'Retire',
    changed: 'retired',
  },
  restore: {
    description:
      'Brings a retired note back, so notebook_list and notebook_find show it again. A date it was given to retire on no longer counts, so give it a new one with notebook_edit when you want one.',
    sentence: 'Restore',
    changed: 'restored',
  },
} as const;

export function buildChangeState(
  change: 'retire' | 'restore',
  parts: NotebookParts,
): Operation<
  NotebookScope,
  NoteInput,
  z.infer<typeof stateOutput>,
  z.infer<typeof noteRefusals.notFound>
> {
  const said = words[change];

  return {
    description: said.description,
    input: noteInput,
    content: [],
    output: stateOutput,
    refusal: noteRefusals.notFound,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.noteID, asker);

      return note === null ? refuse({ kind: 'not-found' }) : undefined;
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, parts, input.noteID);

      const isPrivate = note?.row.isPrivate === true;

      return {
        sentence: `${said.sentence} ${isPrivate ? 'a note of your own' : 'a note'}`,
        fields: buildNoteLines([{ label: 'Note', value: note?.title ?? 'gone' }]),
        approveLabel: `${said.sentence} note`,
      };
    },
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.noteID, asker);

      if (note === null) {
        return refuse({ kind: 'not-found' });
      }

      const changed = await NOTEBOOK_NOTES[change](
        tx,
        { type: NOTE_SUBJECT_TYPE, id: note.row.noteID },
        note.row.version,
      );

      if (changed.kind === 'unchanged') {
        return done({ kind: 'unchanged' });
      }

      invariant(changed.kind === 'applied', () => `a ${change} lands, got ${changed.kind}`);

      return done({ kind: said.changed });
    },
  };
}
