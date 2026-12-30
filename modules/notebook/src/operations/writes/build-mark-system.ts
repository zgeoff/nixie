import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { readMarkStep, writeMarks } from '@heynixie/versions';
import type { MarkStep } from '@heynixie/versions';
import { z } from 'zod';
import { CHANGES_NOTES, NOTE_SUBJECT_TYPE } from '../../constants.ts';
import { markSystemInput } from '../../inputs/mark-system-input.ts';
import type { MarkSystemInput } from '../../inputs/mark-system-input.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookParts, NotebookScope } from '../../types.ts';

const markOutput = z.strictObject({ noteIDs: z.array(noteIDSchema) });
const markRefusal = z.union([noteRefusals.notFound, noteRefusals.staleItems, noteRefusals.notOwn]);

type MarkRefusal = z.infer<typeof markRefusal>;

// All of the notes are marked or none. A note already in the asked state counts as done.
export function buildMarkSystem(
  parts: NotebookParts,
): Operation<NotebookScope, MarkSystemInput, z.infer<typeof markOutput>, MarkRefusal> {
  return {
    description:
      "Marks notes system, so every agent sees them, or makes them agent level again, and returns their IDs. Use it when {{ owner.name }} asks, or when any agent would need what they hold. To change the text of a note, use notebook_edit. The text, versions and links stay, and when one of the notes can't be marked, none is.",
    input: markSystemInput,
    content: [],
    output: markOutput,
    refusal: markRefusal,
    describeRefusal: describeNoteRefusal,

    // a mark counts as an edit of the same note, so a rule about edits covers it
    effects: ['notebook.edit'],
    check: async (input, tx) => {
      const step = await readStep(tx, parts, { actor: tx.action.actor, input });

      return step.kind === 'apply' ? undefined : refuse(toRefusal(step));
    },
    impact: (input) => ({
      ...CHANGES_NOTES,
      uses: input.items.map((item) => ({ type: NOTE_SUBJECT_TYPE, id: item.noteID })),
    }),
    describe: (input) => ({
      sentence: formatSentence(input),
      fields: [],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const step = await readStep(tx, parts, { actor: tx.action.actor, input });

      if (step.kind !== 'apply') {
        return refuse(toRefusal(step));
      }

      await writeMarks(tx, NOTEBOOK_NOTES, { items: step.items, isSystem: input.isSystem });

      return done({ noteIDs: input.items.map((item) => toNoteID(item.noteID)) });
    },
  };
}

interface Marking {
  readonly actor: Parameters<typeof readAsker>[2];
  readonly input: MarkSystemInput;
}

async function readStep(
  tx: ReadTx<NotebookScope>,
  parts: NotebookParts,
  marking: Marking,
): Promise<MarkStep> {
  const actor = marking.actor;
  const input = marking.input;

  const asker = await readAsker(tx, parts, actor);

  return readMarkStep(tx, NOTEBOOK_NOTES, {
    agents: parts.agents,
    reach: asker.reach,
    items: input.items.map((item) => ({ itemID: item.noteID, version: item.version })),
    isSystem: input.isSystem,
  });
}

function toRefusal(step: Exclude<MarkStep, { kind: 'apply' }>): MarkRefusal {
  if (step.kind === 'missing') {
    return { kind: 'not-found' };
  }

  return step.kind === 'stale' ? { kind: 'stale-items' } : { kind: 'not-own' };
}

function formatSentence(input: MarkSystemInput): string {
  const count = input.items.length;
  const what = count === 1 ? 'a note' : `${count} notes`;

  return input.isSystem ? `Let every agent see ${what}` : `Make ${what} agent level`;
}
