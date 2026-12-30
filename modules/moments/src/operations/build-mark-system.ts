import { done, refuse } from '@heynixie/kernel';
import type { Actor, ReadTx } from '@heynixie/kernel';
import { readMarkStep, writeMarks } from '@heynixie/versions';
import type { MarkStep } from '@heynixie/versions';
import { z } from 'zod';
import { CHANGES_MOMENT, MAX_MARKED_MOMENTS, MOMENT_TYPE } from '../constants.ts';
import { momentIDField, momentTarget } from '../inputs/constants.ts';
import { readAsker } from '../reads/read-asker.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import type { MomentRefusal } from './moment-refusal.ts';

const markedMoment = z.strictObject({ momentID: momentIDField, version: momentTarget.version });

const markInput = z.strictObject({
  items: z
    .array(markedMoment)
    .min(1)
    .max(MAX_MARKED_MOMENTS)
    .describe('The moments to mark, each with the version you read.'),
  isSystem: z
    .boolean()
    .describe(
      'true lets every agent see them. false makes them agent level again, which only the agent that kept a moment, or {{ owner.name }}, can do.',
    ),
});

// All of the moments are marked or none. A moment already in the asked state counts as done.
export function buildMarkSystem(parts: MomentParts) {
  return parts.kit.operation({
    description:
      "Marks moments system, so every agent sees them, or makes them agent level again, and returns their IDs. Use it when {{ owner.name }} asks, or when any agent would need what they hold. To change the title of a moment, use moments_edit. Their words and links stay, and when one of them can't be marked, none is.",
    input: markInput,
    output: z.strictObject({ momentIDs: z.array(momentIDOutput) }),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,

    // a mark counts as an edit of the same moment, so a rule about edits covers it
    effects: ['moments.edit'],
    check: async (input, tx) => {
      const step = await readStep(tx, parts, { actor: tx.action.actor, input });

      return step.kind === 'apply' ? undefined : refuse(toRefusal(step));
    },
    impact: (input) => ({
      ...CHANGES_MOMENT,
      uses: input.items.map((item) => ({ type: MOMENT_TYPE, id: item.momentID })),
    }),
    describe: (input) => ({ sentence: formatSentence(input), fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const step = await readStep(tx, parts, { actor: tx.action.actor, input });

      if (step.kind !== 'apply') {
        return refuse(toRefusal(step));
      }

      const marked = await writeMarks(tx, parts.items, {
        items: step.items,
        isSystem: input.isSystem,
      });

      for (const subject of marked) {
        await tx.withdrawQuestions({ type: MOMENT_TYPE, id: subject.id });
      }

      return done({ momentIDs: input.items.map((item) => item.momentID) });
    },
  });
}

type MarkInput = z.infer<typeof markInput>;

interface Marking {
  readonly actor: Pick<Actor, 'id'>;
  readonly input: MarkInput;
}

async function readStep(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  marking: Marking,
): Promise<MarkStep> {
  const asker = await readAsker(tx, parts.options, marking.actor);

  return readMarkStep(tx, parts.items, {
    agents: parts.options.agents,
    reach: asker.reach,
    items: marking.input.items.map((item) => ({ itemID: item.momentID, version: item.version })),
    isSystem: marking.input.isSystem,
  });
}

function toRefusal(step: Exclude<MarkStep, { kind: 'apply' }>): MomentRefusal {
  if (step.kind === 'missing') {
    return { kind: 'not-found' };
  }

  return step.kind === 'stale' ? { kind: 'stale-items' } : { kind: 'not-own' };
}

function formatSentence(input: z.infer<typeof markInput>): string {
  const count = input.items.length;
  const what = count === 1 ? 'a moment' : `${count} moments`;

  return input.isSystem ? `Let every agent see ${what}` : `Make ${what} agent level`;
}
