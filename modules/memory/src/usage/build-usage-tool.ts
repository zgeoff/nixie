import { formatMemoryDay } from '@heynixie/sessions/memory';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { StartedMemoryStore } from '../memory/start-memory-store';
import type { PageShape } from '../recall/build-page-outcome';
import { buildPageOutcome } from '../recall/build-page-outcome';
import type { RecallLineOptions } from '../recall/build-recall-tool';
import { recallLimits } from '../recall/recall-limits';
import { buildUsageCursor } from './build-usage-cursor';
import type { UsageListEntry } from './collect-usage-list';
import { compareUsagePosition } from './compare-usage-position';
import { formatUsageLine } from './format-usage-line';
import { parseUsageCursor } from './parse-usage-cursor';

const maxDays = 3650;
const cursorPattern = String.raw`^(never|[0-9]+)\.[0-9]+$`;

const usageInput = z.strictObject({
  days: wholeNumber()
    .min(1)
    .max(maxDays)
    .describe('How many days with no search or push, such as 30, up to 3650.'),
  cursor: z
    .string()
    .regex(new RegExp(cursorPattern, 'u'))
    .exactOptional()
    .describe(
      "The page before's next value, such as never.12, to read the page after it. Leave " +
        'it out for the first page.',
    ),
});

const nestedItemSchema = z.strictObject({
  itemID: z.string(),
  topic: z.string(),
  gist: z.string(),
  created: z.string().nullable().exactOptional().describe('the day the item was first saved'),
  usage: z.string(),
  neverFiredTriggers: z
    .array(z.string())
    .describe('the trigger phrases of an item that no push ever placed, so none of them fired'),
});

const itemsSchema = z
  .array(nestedItemSchema)
  .describe(
    'the active, unpinned items that no search or push surfaced in the period, the ' +
      'never-surfaced first and then the longest unsurfaced',
  );

const leftOutSchema = z
  .looseObject({
    count: wholeNumber().exactOptional(),
    itemIDs: z.array(z.string()).exactOptional(),
    versions: wholeNumber().exactOptional(),
  })
  .exactOptional();

const usageOutput = z.looseObject({
  items: itemsSchema,
  next: z.string().nullable().describe('pass as cursor to read the next page'),
  searched: z.looseObject({ days: wholeNumber().exactOptional() }),
  leftOut: leftOutSchema,
});

type UsageDependencies = Pick<StartedMemoryStore, 'readUsageList'>;

// A read of what memory holds that nothing surfaces, so it writes no recalled record and counts
// for no item.
export function buildUsageTool(
  memory: UsageDependencies,
  options: Pick<RecallLineOptions, 'clock' | 'defaultZone'>,
): ToolDefinition {
  return defineTool({
    name: 'memory.list_unused',
    description:
      'Lists the active items that no search or push surfaced in the last given days, ' +
      'never-surfaced first, then the longest unsurfaced. Pinned items are left out. Each item shows its ID, topic, gist, ' +
      'created day, usage, and the trigger phrases that never fired. Use it to find items to ' +
      'retire with memory.retire or reword with memory.edit. Each page is capped, and next ' +
      'continues the list.',
    input: usageInput,
    output: usageOutput,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        items: 'untrusted',
        next: 'owner_data',
        searched: 'owner_data',
        leftOut: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;
      const after = parseUsageCursor(input.cursor);

      const entries = await memory.readUsageList({
        days: input.days,
        beforeSequence: context.callSequence,
      });

      const nowMs = options.clock.now();

      const shape: PageShape<UsageListEntry> = {
        key: 'items',
        toEntry: (entry) => ({
          itemID: entry.itemID,
          topic: entry.topic,
          gist: entry.gist,
          created:
            entry.createdAtMs === null
              ? null
              : formatMemoryDay(entry.createdAtMs, {
                  defaultZone: options.defaultZone,
                  now: new Date(nowMs),
                }),
          usage: formatUsageLine(entry.report, { nowMs, defaultZone: options.defaultZone }),
          neverFiredTriggers: [...entry.neverFiredTriggers],
        }),
        toRecordEntries: (kept) => ({ items: kept.map((entry) => ({ itemID: entry.itemID })) }),
        toUUIDs: (entry) => [[entry.itemID, entry.itemUUID]],
        toCursor: (entry) =>
          buildUsageCursor({
            surfacedAtMs: entry.report.lastSurfacedAtMs,
            createdSequence: entry.createdSequence,
          }),
      };

      const remaining =
        after === null
          ? entries
          : entries.filter(
              (entry) =>
                compareUsagePosition(
                  {
                    surfacedAtMs: entry.report.lastSurfacedAtMs,
                    createdSequence: entry.createdSequence,
                  },
                  after,
                ) > 0,
            );

      return buildPageOutcome(
        { entries: remaining.slice(0, recallLimits.max), total: remaining.length },
        shape,
        { offset: 0, searched: { days: input.days } },
      );
    },
  });
}
