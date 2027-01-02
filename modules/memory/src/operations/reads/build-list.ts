import { done, field } from '@heynixie/kernel';
import type { ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import { heldItemFields, requireReach } from '@heynixie/versions';
import type { HeldItem, Reach } from '@heynixie/versions';
import { z } from 'zod';
import {
  DAY_MS,
  ENDING_ITEM_DAYS,
  LIST_PAGE,
  NEW_ITEM_DAYS,
  READS_MEMORY,
} from '../../constants.ts';
import { listInput } from '../../inputs/list-input.ts';
import type { ListInput } from '../../inputs/list-input.ts';
import { buildInventory } from '../../items/build-inventory.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import { recalledItemOutput } from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { readRecalledItems } from './read-recalled-items.ts';

const nameless = {
  itemID: field.id('memory.item'),
  shortID: z.string(),
  createdAtMs: field.time(),
  changedAtMs: field.time(),
  ...heldItemFields,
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
  inventory: z.hash('sha256').exactOptional(),
  after: z.string().nullable(),
});

// The lists of the user's own page, and its export, a page at a time. The newest item comes first, and
// in the list of those that end, the one that ends the soonest.
export function buildList(
  parts: MemoryParts,
): Operation<MemoryScope, ListInput, z.infer<typeof listOutput>> {
  return {
    description:
      'Lists the memory items in one state, 50 a page. A forgotten item is its short ID and its times.',
    input: listInput,
    output: listOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'List memory items', fields: [] }),
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const rows = await readListRows(tx, parts, input, reach);

      const rest =
        input.after === undefined
          ? rows
          : cutRowsAfter(rows, input.after, input.state === 'ending');

      const page = rest.slice(0, LIST_PAGE);
      const last = page.at(-1);

      return done({
        items: await readListedItems(tx, parts, { input, reach, page }),
        total: rows.length,
        ...(input.includeInventory === true ? { inventory: buildInventory(rows) } : {}),
        after: rest.length > LIST_PAGE && last !== undefined ? formatCursor(last) : null,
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
  readonly held: HeldItem;
  readonly shortID: string;
  readonly version: number;
  readonly state: 'active' | 'retired';
  readonly createdAtMs: number;
  readonly changedAtMs: number;
}

async function readListRows(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: ListInput,
  reach: Reach,
): Promise<readonly ListRow[]> {
  const held = await readHeldMemory(tx, parts, { reach, whose: input.whose });

  const isEnding = input.state === 'ending';
  const isActive = ['active', 'new', 'ending'].includes(input.state);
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
    .selectAll('item')
    .select(['created.seq', 'facts.until_ms'])
    .where('item.is_forgotten', '=', isForgotten);

  if (input.state !== 'forgotten') {
    select = select.where('item.is_retired', '=', isRetired);
  }

  if (input.state === 'new') {
    select = select.where('item.created_at_ms', '>', tx.nowMs - NEW_ITEM_DAYS * DAY_MS);
  }

  if (isEnding) {
    select = select.where('facts.until_ms', '<=', tx.nowMs + ENDING_ITEM_DAYS * DAY_MS);
  }

  const rows = await select.execute();

  return rows
    .flatMap((row): ListRow[] => {
      const owner = held.get(row.item_id);

      return owner === undefined || (input.includeInventory === true && !owner.isOwn)
        ? []
        : [
            {
              itemID: row.item_id,
              shortID: row.short_id,
              version: row.version,
              state: row.is_retired === 1 ? 'retired' : 'active',
              createdAtMs: row.created_at_ms,
              changedAtMs: row.changed_at_ms,
              place: isEnding ? (row.until_ms ?? 0) : row.seq,
              held: owner,
            },
          ];
    })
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

interface Listing {
  readonly input: ListInput;
  readonly reach: Reach;
  readonly page: readonly ListRow[];
}

async function readListedItems(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  listing: Listing,
): Promise<ListedItem[]> {
  const input = listing.input;
  const page = listing.page;

  if (input.state === 'forgotten') {
    return page.map((row) => toForgottenItem(row));
  }

  const lookups = await readMemoryItems(
    tx,
    parts,
    page.map((row) => row.itemID),
    listing.reach,
  );

  const items = await readRecalledItems(tx, parts, lookups, {
    action: tx.action,
    includeHistory: input.includeHistory === true,
    describesSources: true,
  });

  const itemOf = new Map<string, (typeof items)[number]>(items.map((item) => [item.itemID, item]));

  return page.map((row) => {
    const item = itemOf.get(row.itemID);

    return item === undefined ? toDamagedItem(row) : { kind: 'item', item };
  });
}

function toForgottenItem(row: ListRow): ListedItem {
  return { kind: 'forgotten', ...toNameless(row) };
}

function toNameless(row: ListRow) {
  return {
    agentID: row.held.agentID,
    isSystem: row.held.isSystem,
    itemID: toItemID(row.itemID),
    shortID: row.shortID,
    createdAtMs: row.createdAtMs,
    changedAtMs: row.changedAtMs,
  };
}

function toDamagedItem(row: ListRow): ListedItem {
  return { kind: 'damaged', ...toNameless(row), version: row.version, state: row.state };
}

function formatCursor(row: ListRow): string {
  return `${row.place}.${row.itemID}`;
}
