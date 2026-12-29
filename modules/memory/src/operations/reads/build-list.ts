import { done, field } from '@heynixie/kernel';
import type { ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import {
  DAY_MS,
  ENDING_ITEM_DAYS,
  LIST_PAGE,
  NEW_ITEM_DAYS,
  PINNED_FLAG,
  READS_MEMORY,
} from '../../constants.ts';
import { listInput } from '../../inputs/list-input.ts';
import type { ListInput } from '../../inputs/list-input.ts';
import { countTokens } from '../../items/count-tokens.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import { recalledItemOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { readPinnedItems } from './read-pinned-items.ts';
import { readRecalledItems } from './read-recalled-items.ts';

const nameless = {
  itemID: field.id('memory.item'),
  shortID: z.string(),
  createdAtMs: field.time(),
  changedAtMs: field.time(),
};

const listedItemOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), item: recalledItemOutput }),

  // an item whose words can't be read, which can still be forgotten
  z.object({
    kind: z.literal('damaged'),
    ...nameless,
    version: z.int(),
    state: z.enum(['active', 'retired']),
  }),
  z.object({ kind: z.literal('forgotten'), ...nameless }),
]);

const listOutput = z.object({
  items: z.array(listedItemOutput),
  total: z.int(),
  after: z.string().nullable(),
  core: z.object({ items: z.int(), tokens: z.int(), budgetTokens: z.int() }),
});

// The lists of the user's own page, and its export, a page at a time. The newest item comes first, and
// in the list of those that end, the one that ends the soonest.
export function buildList(
  parts: MemoryParts,
): Operation<MemoryScope, ListInput, z.infer<typeof listOutput>> {
  return {
    description:
      'Lists the memory items in one state, 50 a page, with how full the pinned space is. A forgotten item is its short ID and its times.',
    input: listInput,
    output: listOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'List memory items', fields: [] }),
    apply: async (tx, input) => {
      const rows = await readListRows(tx, input);

      const rest =
        input.after === undefined
          ? rows
          : cutRowsAfter(rows, input.after, input.state === 'ending');

      const page = rest.slice(0, LIST_PAGE);
      const last = page.at(-1);

      const pins = await readPinnedItems(tx, parts, tx.action);

      return done({
        items: await readListedItems(tx, parts, input, page),
        total: rows.length,
        after: rest.length > LIST_PAGE && last !== undefined ? formatCursor(last) : null,
        core: {
          items: pins.pinned.length + pins.unread.length,
          tokens: pins.pinned.reduce((total, item) => total + countTokens(item.text), 0),
          budgetTokens: parts.pinnedCoreTokens,
        },
      });
    },
  };
}

interface ListPosition {
  readonly itemID: string;

  // What orders the list: the place of the item's first change, or its end time in the list of those
  // that end.
  readonly place: number;
}

interface ListRow extends ListPosition {
  readonly shortID: string;
  readonly version: number;
  readonly state: 'active' | 'retired';
  readonly createdAtMs: number;
  readonly changedAtMs: number;
}

async function readListRows(
  tx: ReadTx<MemoryScope>,
  input: ListInput,
): Promise<readonly ListRow[]> {
  const isEnding = input.state === 'ending';
  const isActive = ['active', 'pinned', 'new', 'ending'].includes(input.state);
  const isForgotten = input.state === 'forgotten' ? 1 : 0;
  const isRetired = isActive ? 0 : 1;

  let select = tx.db
    .selectFrom('memory_item_items as item')
    .innerJoin('memory_item_changes as created', (join) =>
      join.onRef('created.item_id', '=', 'item.item_id').on('created.kind', '=', 'write'),
    )
    .leftJoin('memory_facts as facts', (join) =>
      join.onRef('facts.item_id', '=', 'item.item_id').onRef('facts.version', '=', 'item.version'),
    )
    .leftJoin('memory_item_flags as pin', (join) =>
      join.onRef('pin.item_id', '=', 'item.item_id').on('pin.flag', '=', PINNED_FLAG),
    )
    .selectAll('item')
    .select(['created.seq', 'facts.until_ms'])
    .where('item.is_forgotten', '=', isForgotten);

  if (input.state !== 'forgotten') {
    select = select.where('item.is_retired', '=', isRetired);
  }

  if (input.state === 'pinned') {
    select = select.where('pin.flag', 'is not', null);
  }

  if (input.state === 'new') {
    select = select.where('item.created_at_ms', '>', tx.nowMs - NEW_ITEM_DAYS * DAY_MS);
  }

  if (isEnding) {
    select = select.where('facts.until_ms', '<=', tx.nowMs + ENDING_ITEM_DAYS * DAY_MS);
  }

  const rows = await select.execute();

  return rows
    .map((row): ListRow => ({
      itemID: row.item_id,
      shortID: row.short_id,
      version: row.version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      createdAtMs: row.created_at_ms,
      changedAtMs: row.changed_at_ms,
      place: isEnding ? (row.until_ms ?? 0) : row.seq,
    }))
    .toSorted((left, right) => compareListPositions(left, right, isEnding));
}

function compareListPositions(left: ListPosition, right: ListPosition, isEnding: boolean): number {
  return (
    (isEnding ? left.place - right.place : right.place - left.place) ||
    left.itemID.localeCompare(right.itemID)
  );
}

// What follows the last item of the page before. When that item left the list since, the next page
// goes on from the place it had, so a page never starts again from the top.
function cutRowsAfter(
  rows: readonly ListRow[],
  after: string,
  isEnding: boolean,
): readonly ListRow[] {
  const separator = after.indexOf('.');
  const cursor = { place: Number(after.slice(0, separator)), itemID: after.slice(separator + 1) };

  return rows.filter((row) => compareListPositions(row, cursor, isEnding) > 0);
}

type ListedItem = z.infer<typeof listOutput>['items'][number];

async function readListedItems(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  input: ListInput,
  page: readonly ListRow[],
): Promise<ListedItem[]> {
  const toNameless = (row: ListRow) => ({
    itemID: toItemID(row.itemID),
    shortID: row.shortID,
    createdAtMs: row.createdAtMs,
    changedAtMs: row.changedAtMs,
  });

  if (input.state === 'forgotten') {
    return page.map((row) => ({ kind: 'forgotten', ...toNameless(row) }));
  }

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    page.map((row) => row.itemID),
  );

  const items = await readRecalledItems(tx, parts, lookups, {
    action: tx.action,
    includeHistory: input.includeHistory === true,
    describesSources: true,
  });

  const itemOf = new Map<string, (typeof items)[number]>(items.map((item) => [item.itemID, item]));

  return page.map((row) => {
    const item = itemOf.get(row.itemID);

    return item === undefined
      ? { kind: 'damaged', ...toNameless(row), version: row.version, state: row.state }
      : { kind: 'item', item };
  });
}

function formatCursor(row: ListRow): string {
  return `${row.place}.${row.itemID}`;
}
