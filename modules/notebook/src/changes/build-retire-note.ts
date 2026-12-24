import type { ReadTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { NoteIDInput } from '../inputs/note-id-input.ts';
import { noteIDInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import { readVersionContent } from '../reads/read-version-content.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NoteRow, NotebookContext, NotebookScope } from '../types.ts';
import { describeRetire } from './describe/describe-retire.ts';

const retireOutput = z.strictObject({ kind: z.literal('retired') });

const retireRefusal = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('already-retired') }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

// Keeps the note, its versions and its links readable, and stops edits. notebook.forget erases it.
export function buildRetireNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_retire',
    description:
      'Retires a note you are done with but want to keep, so notebook_list and notebook_find leave it out unless you ask for all. Use it for a note that no longer needs your attention, such as finished research. You can still read it, with every version and link, but not edit it, and no tool brings it back. To erase a note, use notebook_forget.',
    input: noteIDInput,
    output: retireOutput,
    refusal: retireRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'already-retired' }, () => 'The note is retired already.')
        .with({ kind: 'not-found' }, () => 'There is no note with that ID.')
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readRetirable(tx, input, context.isAssistant(tx.action.actor.id));

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: (input, tx) => describeRetire(tx, input),
    apply: async (tx, input) => {
      const found = await readRetirable(tx, input, context.isAssistant(tx.action.actor.id));

      if (found.kind === 'refused') {
        return found;
      }

      const note = { type: NOTE_SUBJECT_TYPE, id: found.row.noteID } as const;

      const retired = await NOTEBOOK_NOTES.retire(tx, note, found.row.version);

      if (retired.kind !== 'applied') {
        throw new Error(`the retirement of note ${note.id} ended ${retired.kind}`);
      }

      await tx.withdrawQuestions(note);

      return done({ kind: 'retired' });
    },
  });
}

type Retirable =
  | { readonly kind: 'found'; readonly row: NoteRow }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof retireRefusal> };

async function readRetirable(
  tx: ReadTx<NotebookScope>,
  input: NoteIDInput,
  isAssistant: boolean,
): Promise<Retirable> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined || row.state === 'forgotten') {
    return refuse({ kind: 'not-found' });
  }

  if (row.state === 'retired') {
    return refuse({ kind: 'already-retired' });
  }

  // A note whose words can't be opened can't be retired, so the check fails before anyone is asked.
  if (row.contentEvent !== null) {
    await readVersionContent(tx, row.contentEvent);
  }

  return { kind: 'found', row };
}
