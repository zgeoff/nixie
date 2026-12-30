import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { heldItemFields, requireReach } from '@heynixie/versions';
import { z } from 'zod';
import { DAY_MS, LIST_PAGE, READS_MEMORY } from '../../constants.ts';
import { listUnusedInput } from '../../inputs/list-unused-input.ts';
import type { ListUnusedInput } from '../../inputs/list-unused-input.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import { collectUnused } from '../../usage/collect-unused.ts';
import { formatUsage } from '../../usage/format-usage.ts';
import { readUsage } from '../../usage/read-usage.ts';
import type { MemoryParts } from '../types.ts';

const unusedItem = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  gist: field.outsideText(),
  topic: field.outsideText(),
  subject: z.enum(['owner', 'shared', 'self']),
  version: z.int(),
  usage: z.string(),
  ...heldItemFields,

  // the name of the agent that a note about itself is about, when that isn't you
  about: z.string().exactOptional(),
});

const listUnusedOutput = z.object({
  items: z.array(unusedItem),
  total: z.int(),

  // when the first item was counted, or null while nothing was
  sinceMs: field.time().nullable(),
  after: z.string().nullable(),
});

// The items in use that no search and no turn brought up lately.
export function buildListUnused(
  parts: MemoryParts,
): Operation<MemoryScope, ListUnusedInput, z.infer<typeof listUnusedOutput>> {
  return {
    description:
      'Lists memory items that have not come up for a while, those that never came up first, each with its gist, topic and how often it came up. Use it when you tidy your memory, to find items to retire or to merge. since says when the counts start, so an item older than that may have come up before. An unused item can still be true, so read it with memory_recall before you retire it.',
    toolName: 'memory_list_unused',
    input: listUnusedInput,
    output: listUnusedOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'List the memory items that never come up', fields: [] }),
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const rows = await readLabelRows(tx, parts, { reach, whose: input.whose });

      const listed = rows.filter((row) => row.state === 'active');

      const usage = await readUsage(
        tx,
        listed.map((row) => row.itemID),
      );

      const unused = collectUnused(listed, usage, tx.nowMs - input.days * DAY_MS);
      const start = input.after === undefined ? 0 : Number(input.after);
      const end = start + LIST_PAGE;
      const page = unused.slice(start, end);

      const first = await tx.db
        .selectFrom('memory_usage')
        .select((eb) => eb.fn.min('first_at_ms').as('since_ms'))
        .executeTakeFirst();

      return done({
        items: page.map((item) => toUnusedItem(item, tx.nowMs)),
        total: unused.length,
        sinceMs: first?.since_ms ?? null,
        after: end < unused.length ? String(end) : null,
      });
    },
  };
}

function toUnusedItem(item: ReturnType<typeof collectUnused>[number], nowMs: number) {
  return {
    itemID: toItemID(item.row.itemID),
    shortID: item.row.shortID,
    gist: item.row.gist,
    topic: item.row.topic,
    subject: item.row.subject,
    version: item.row.version,
    usage: formatUsage(item.usage, nowMs),
    agentID: item.row.agentID,
    isSystem: item.row.isSystem,
    ...(item.row.aboutName === null ? {} : { about: item.row.aboutName }),
  };
}
