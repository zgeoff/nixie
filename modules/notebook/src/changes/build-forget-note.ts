import type { ReadTx } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { ForgetNoteInput } from '../inputs/note-id-input.ts';
import { forgetNoteInput } from '../inputs/note-id-input.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { NotebookContext, NotebookScope } from '../types.ts';
import { describeForget } from './describe/describe-forget.ts';

const forgetOutput = z.strictObject({
  kind: z.literal('forgotten'),

  // a damaged record hid what it links to, so something that quotes the note may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const forgetRefusal = z.discriminatedUnion('kind', [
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
      'cannot be undone.',
    input: forgetNoteInput,
    output: forgetOutput,
    refusal: forgetRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'already-forgotten' }, () => 'The note is forgotten already.')
        .with(
          { kind: 'stale' },
          (stale) =>
            `The note changed to version ${stale.version} since it was read, so nothing was forgotten. Read it again before you forget it.`,
        )
        .with({ kind: 'not-found' }, () => 'There is no note with that ID.')
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readForgettable(tx, input, context.isAssistant(tx.action.actor.id));

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
      uses: [{ type: NOTE_SUBJECT_TYPE, id: input.noteID }],
    }),
    describe: (input, tx) => describeForget(tx, input),
    sources: () => [],
    apply: async (tx, input) => {
      const found = await readForgettable(tx, input, context.isAssistant(tx.action.actor.id));

      if (found.kind === 'refused') {
        return found;
      }

      const erased = await tx.forget({ type: NOTE_SUBJECT_TYPE, id: found.noteID });

      return done({
        kind: 'forgotten',
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      });
    },
  });
}

type Forgettable =
  | { readonly kind: 'found'; readonly noteID: string }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof forgetRefusal> };

async function readForgettable(
  tx: ReadTx<NotebookScope>,
  input: ForgetNoteInput,
  isAssistant: boolean,
): Promise<Forgettable> {
  const row = await readVisibleNote(tx, input.noteID, isAssistant);

  if (row === undefined) {
    return refuse({ kind: 'not-found' });
  }

  if (row.state === 'forgotten') {
    return refuse({ kind: 'already-forgotten' });
  }

  return input.version === row.version
    ? { kind: 'found', noteID: row.noteID }
    : refuse({ kind: 'stale', version: row.version });
}
