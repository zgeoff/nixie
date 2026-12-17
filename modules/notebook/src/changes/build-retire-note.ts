import type { ApplyTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import type { NoteIDInput } from '../inputs/note-id-input.ts';
import { noteIDInput } from '../inputs/note-id-input.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import { describeRetire } from './describe/describe-retire.ts';

const retireOutput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('retired') }),
  z.strictObject({ kind: z.literal('already-retired') }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

// Keeps the note, its versions and its links readable, and stops edits. notebook.forget erases it.
export function buildRetireNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_retire',
    description:
      'Retires a note you are done with but want to keep, so notebook_list and notebook_find ' +
      'leave it out unless asked for all. Use it for a note that no longer needs your attention, ' +
      'such as finished research. A retired note keeps every version and link, and you can still ' +
      'read it, but not edit it.',
    input: noteIDInput,
    output: retireOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input, tx) => describeRetire(tx, input),
    apply: async (tx, input) => {
      const output = await writeRetire(tx, input, context.isAssistant(tx.action.actor.id));

      return done(output);
    },
  });
}

type RetireOutput = z.infer<typeof retireOutput>;

async function writeRetire(
  tx: ApplyTx<NotebookScope, never>,
  input: NoteIDInput,
  isAssistant: boolean,
): Promise<RetireOutput> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined || row.state === 'forgotten') {
    return { kind: 'not-found' };
  }

  if (row.state === 'retired') {
    return { kind: 'already-retired' };
  }

  const retired = await NOTEBOOK_NOTES.retire(
    tx,
    { type: 'notebook.note', id: row.noteID },
    row.version,
  );

  if (retired.kind !== 'applied') {
    throw new Error(`the retirement of note ${row.noteID} ended ${retired.kind}`);
  }

  return { kind: 'retired' };
}
