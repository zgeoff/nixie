import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { SYSTEM_FLAG, pickMarkStep, requireReach } from '@heynixie/versions';
import type { MarkStep, Reach } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { markSystemInput } from '../../inputs/mark-system-input.ts';
import type { MarkSystemInput } from '../../inputs/mark-system-input.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal } from '../written-output.ts';
import { buildChangeImpact, listChangeEffects, readItemSubjects } from './build-change-impact.ts';

// A mark counts as an edit of the same item, so a rule about edits covers it.
const EFFECT = 'memory.edit';
const markedOutput = z.object({ itemIDs: z.array(field.id('memory.item')) });

// Marks items system, or agent level again, all of them or none. It keeps each item's version, words,
// sources and links, and writes no news.
export function buildMarkSystem(
  parts: MemoryParts,
): Operation<
  MemoryScope,
  MarkSystemInput,
  z.infer<typeof markedOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      'Marks memory items system, so every agent sees them, or makes them agent level again, and returns their IDs. Mark an item system when {{ owner.name }} asks, or when any agent would need the fact, such as an allergy.',
    toolName: 'memory_mark_system',
    input: markSystemInput,
    output: markedOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(EFFECT),
    check: async (input, tx) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const step = await readMarkStep(tx, parts, reach, input);

      return step.kind === 'apply' ? undefined : refuse(toRefusal(step));
    },
    impact: async (input, tx) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      const itemIDs = input.items.map((item) => item.itemID);

      const subjects = await readItemSubjects(tx, parts, itemIDs, reach);

      return buildChangeImpact(
        EFFECT,
        subjects,
        itemIDs.map((id) => ({ type: MEMORY_ITEM_TYPE, id })),
      );
    },
    describe: (input) => ({
      sentence: formatSentence(input),
      fields: [],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const step = await readMarkStep(tx, parts, reach, input);

      if (step.kind !== 'apply') {
        return refuse(toRefusal(step));
      }

      for (const item of step.items) {
        const subject = { type: MEMORY_ITEM_TYPE, id: item.itemID } as const;

        const marked = await parts.items.flag(tx, subject, {
          base: item.version,
          name: SYSTEM_FLAG,
          on: input.isSystem,
        });

        invariant(marked.kind === 'applied', 'the step checked each item it marks');

        await tx.withdrawQuestions(subject);
      }

      return done({ itemIDs: input.items.map((item) => toItemID(item.itemID)) });
    },
  };
}

async function readMarkStep(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  reach: Reach,
  input: MarkSystemInput,
): Promise<MarkStep> {
  const itemIDs = input.items.map((item) => item.itemID);

  const held = await readHeldMemory(tx, parts, { reach, itemIDs });

  const rows = await tx.db
    .selectFrom('memory_item_items')
    .select(['item_id', 'version'])
    .where('item_id', 'in', itemIDs)
    .where('is_forgotten', '=', 0)
    .execute();

  return pickMarkStep(input.items, {
    held,
    versions: new Map(rows.map((row) => [row.item_id, row.version])),
    isSystem: input.isSystem,
  });
}

function toRefusal(step: Exclude<MarkStep, { kind: 'apply' }>): MemoryRefusal {
  const items = step.itemIDs.map((itemID) => toItemID(itemID));

  if (step.kind === 'missing') {
    return {
      kind: 'not-found',
      message: 'No memory item has that ID. Find it with memory_recall.',
    };
  }

  if (step.kind === 'stale') {
    return {
      kind: 'stale-items',
      message: `${items.length} of these items changed since they were read, so nothing was marked. Read them again.`,
      items,
    };
  }

  return {
    kind: 'not-own',
    message:
      'Only the agent that made an item, or the user, can make it agent level again, so nothing was marked.',
    items,
  };
}

function formatSentence(input: MarkSystemInput): string {
  const count = input.items.length;
  const what = count === 1 ? 'a memory item' : `${count} memory items`;

  return input.isSystem ? `Let every agent see ${what}` : `Make ${what} agent level`;
}
