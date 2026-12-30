import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { buildNoteLines } from '../../cards/build-note-lines.ts';
import { readCardNote } from '../../cards/read-card-note.ts';
import { NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { forgetInput } from '../../inputs/forget-input.ts';
import type { ForgetInput } from '../../inputs/forget-input.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { readNote } from '../../reads/read-note.ts';
import type { CurrentNote } from '../../reads/read-note.ts';
import { readShownLinks } from '../../reads/read-shown-links.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const forgetOutput = z.strictObject({
  kind: z.literal('forgotten'),
});

const forgetRefusal = z.union([noteRefusals.notFound, noteRefusals.stale, noteRefusals.notOwn]);

type ForgetRefusal = z.infer<typeof forgetRefusal>;

const FORGETS_NOTES = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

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
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.noteID, asker);

      const refusal = pickForgetRefusal(note, input, asker);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({
      ...FORGETS_NOTES,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: async (input, tx) => {
      const note = await readCardNote(tx, parts, input.noteID);

      if (note === null) {
        return {
          sentence: 'Forget a note, for good',
          fields: [{ label: 'Note', value: 'gone' }],
          approveLabel: 'Forget note',
        };
      }

      const row = note.row;

      const links = await readShownLinks(tx, row.noteID, {
        agents: parts.agents,
        reach: { kind: 'every' },
      });

      return {
        sentence: row.isPrivate ? 'Forget a note of your own, for good' : 'Forget a note, for good',
        fields: buildNoteLines([
          { label: 'Note', value: note.title },
          { label: 'Version', value: String(row.version) },
          { label: 'Versions that go', value: String(row.version - row.firstVersion + 1) },
          { label: 'Links that go', value: String(links.outgoing.length) },
          { label: 'Links to it that stay', value: String(links.incoming.length) },
        ]),
        approveLabel: 'Forget note',
        basis: String(row.version),
      };
    },
    sources: () => [],
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts, tx.action.actor);
      const note = await readNote(tx, input.noteID, asker);

      const refusal = pickForgetRefusal(note, input, asker);

      if (note === null || refusal !== null) {
        return refuse(refusal ?? { kind: 'not-found' });
      }

      // the thread hears of it only if its agent could read the note
      const heard = await readAsker(tx, parts, parts.threadActor);

      const isHeard = (await readNoteRow(tx, note.row.noteID, heard)) !== null;

      await tx.forget({ type: NOTE_SUBJECT_TYPE, id: note.row.noteID });

      if (parts.isOwner(tx.action.actor) && isHeard) {
        await parts.writeForgottenNews(tx, { noteID: note.row.noteID, shortID: note.row.shortID });
      }

      return done({
        kind: 'forgotten',
      });
    },
  };
}

function pickForgetRefusal(
  note: CurrentNote | null,
  input: ForgetInput,
  asker: HeldQuery,
): ForgetRefusal | null {
  if (note === null) {
    return { kind: 'not-found' };
  }

  if (asker.reach.kind === 'agent' && !note.row.isOwn) {
    return { kind: 'not-own' };
  }

  return input.version !== undefined && input.version !== note.row.version
    ? { kind: 'stale', version: note.row.version }
    : null;
}
