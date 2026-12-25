import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import { readCardNote } from '../../cards/read-card-note.ts';
import { NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { forgetInput } from '../../inputs/forget-input.ts';
import type { ForgetInput } from '../../inputs/forget-input.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { readShownLinks } from '../../reads/read-shown-links.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const forgetOutput = z.strictObject({
  kind: z.literal('forgotten'),

  // a damaged record hid what it links to, so something that quotes the note may stay
  mayLeaveQuotes: z.literal(true).optional(),
});

const forgetRefusal = z.union([noteRefusals.notFound, noteRefusals.stale]);

type ForgetRefusal = z.infer<typeof forgetRefusal>;

const FORGETS_NOTES = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// It opens no version, so a note that can't be read goes too.
export function buildForget(
  parts: NotebookParts,
): Operation<NotebookScope, ForgetInput, z.infer<typeof forgetOutput>, ForgetRefusal> {
  return {
    description:
      'Forgets a note for good: erases every version of it and its own links. Links from other notes to it stay, and notebook_list_broken_links lists them. It cannot be undone, so {{ owner.name }} is asked first. To put a note away and keep it, use notebook_retire.',
    input: forgetInput,
    content: [],
    output: forgetOutput,
    refusal: forgetRefusal,
    describeRefusal: describeNoteRefusal,
    check: async (input, tx) => {
      const row = await readNoteRow(tx, input.noteID);

      const refusal = pickForgetRefusal(row, input);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({
      ...FORGETS_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, input.noteID);

      if (note === null) {
        return {
          sentence: 'Forget a note, for good',
          fields: [{ label: 'Note', value: 'gone' }],
          approveLabel: 'Forget note',
        };
      }

      const row = note.row;

      // Only the user reads a card, so an ordinary note's counts leave private notes out. The counts of a
      // private note are folded with its title.
      const reader = { isOwner: true, showsPrivate: row.isPrivate };

      const links = await readShownLinks(tx, reader, row.noteID);

      return {
        sentence: row.isPrivate ? 'Forget a private note, for good' : 'Forget a note, for good',
        fields: buildNoteLines(
          [
            { label: 'Note', value: note.title },
            { label: 'Version', value: String(row.version) },
            { label: 'Versions that go', value: String(row.version - row.firstVersion + 1) },
            { label: 'Links that go', value: String(links.outgoing.length) },
            { label: 'Links to it that stay', value: String(links.incoming.length) },
          ],
          row.isPrivate,
        ),
        approveLabel: 'Forget note',
        basis: String(row.version),
      };
    },
    sources: () => [],
    apply: async (tx, input) => {
      const row = await readNoteRow(tx, input.noteID);

      const refusal = pickForgetRefusal(row, input);

      if (row === null || refusal !== null) {
        return refuse(refusal ?? { kind: 'not-found' });
      }

      const erased = await tx.forget({ type: NOTE_SUBJECT_TYPE, id: row.noteID });

      if (parts.tellsForgets && parts.isOwner(tx.action.actor)) {
        await parts.writeForgottenNews(tx, { noteID: row.noteID, shortID: row.shortID });
      }

      return done({
        kind: 'forgotten',
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true as const } : {}),
      });
    },
  };
}

function pickForgetRefusal(row: NoteRow | null, input: ForgetInput): ForgetRefusal | null {
  if (row === null) {
    return { kind: 'not-found' };
  }

  return input.version !== undefined && input.version !== row.version
    ? { kind: 'stale', version: row.version }
    : null;
}
