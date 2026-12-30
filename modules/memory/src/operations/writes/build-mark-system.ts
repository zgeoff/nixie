import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { readMarkStep, requireReach, writeMarks } from '@heynixie/versions';
import type { MarkRequest, MarkStep, Reach } from '@heynixie/versions';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { markSystemInput } from '../../inputs/mark-system-input.ts';
import type { MarkSystemInput } from '../../inputs/mark-system-input.ts';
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
      "Marks memory items system, so every agent sees them, or makes them agent level again, and returns their IDs. Use it when {{ owner.name }} asks, or when any agent would need the fact, such as an allergy. To change what an item says, use memory_edit. When one of the items can't be marked, none is.",
    toolName: 'memory_mark_system',
    input: markSystemInput,
    output: markedOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(EFFECT),
    check: async (input, tx) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const step = await readMarkStep(tx, parts.items, toRequest(parts, reach, input));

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
      const step = await readMarkStep(tx, parts.items, toRequest(parts, reach, input));

      if (step.kind !== 'apply') {
        return refuse(toRefusal(step));
      }

      const marked = await writeMarks(tx, parts.items, {
        items: step.items,
        isSystem: input.isSystem,
      });

      for (const subject of marked) {
        await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: subject.id });
      }

      return done({ itemIDs: input.items.map((item) => toItemID(item.itemID)) });
    },
  };
}

function toRequest(parts: MemoryParts, reach: Reach, input: MarkSystemInput): MarkRequest {
  return { agents: parts.agents, reach, items: input.items, isSystem: input.isSystem };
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
