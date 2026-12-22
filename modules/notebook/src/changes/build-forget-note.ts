import type { ApplyTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import type { ForgetNoteInput } from '../inputs/note-id-input.ts';
import { forgetNoteInput } from '../inputs/note-id-input.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import { describeForget } from './describe/describe-forget.ts';

const forgetOutput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('forgotten'),

    // a damaged record hid what it links to, so something that quotes the note may stay
    mayLeaveQuotes: z.literal(true).exactOptional(),
  }),
  z.strictObject({ kind: z.literal('already-forgotten') }),
  z.strictObject({ kind: z.literal('stale'), version: z.int() }),
  z.strictObject({ kind: z.literal('not-found') }),
]);

// Erases the note's events, every link to it or its events, and every history event those were
// copied from, so no copy of the text is left in the log. A link made since the version goes with
// the note, because a link leaves the version as it was.
export function buildForgetNote(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_forget',
    description:
      'Forgets one of your notes for good, with every version and every link from it. Use it ' +
      'for a note you no longer need. To keep a note out of the way, use notebook_retire. Give ' +
      'the version you read, so you never erase a version you have not seen: a forget from an ' +
      'older version comes back stale and erases nothing. The note is erased at once, and it ' +
      'cannot be undone. When mayLeaveQuotes is true, a record of the note was damaged, so ' +
      'something that quotes it may stay.',
    input: forgetNoteInput,
    output: forgetOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input, tx) => describeForget(tx, input),
    sources: () => [],
    apply: async (tx, input) => {
      const output = await writeForget(tx, input, context.isAssistant(tx.action.actor.id));

      return done(output);
    },
  });
}

type ForgetOutput = z.infer<typeof forgetOutput>;

async function writeForget(
  tx: ApplyTx<NotebookScope, never>,
  input: ForgetNoteInput,
  isAssistant: boolean,
): Promise<ForgetOutput> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined) {
    return { kind: 'not-found' };
  }

  if (row.state === 'forgotten') {
    return { kind: 'already-forgotten' };
  }

  if (input.version !== row.version) {
    return { kind: 'stale', version: row.version };
  }

  const erased = await tx.forget({ type: 'notebook.note', id: row.noteID });

  return {
    kind: 'forgotten',
    ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
  };
}
