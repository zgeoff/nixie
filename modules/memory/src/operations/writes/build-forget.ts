import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { forgetInput } from '../../inputs/forget-input.ts';
import type { ForgetInput } from '../../inputs/forget-input.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import { memoryRefusal } from '../written-output.ts';
import { collectStaleItems } from './collect-stale-items.ts';
import type { HeldItem } from './collect-stale-items.ts';

const forgottenOutput = z.object({
  kind: z.literal('forgotten'),
  itemIDs: z.array(field.id('memory.item')),

  // what a forget of everything has still to do, and what its next call takes
  left: z.object({ items: z.int(), startedAtMs: field.time() }).exactOptional(),

  // a damaged record hid what it links to, so something that quotes an item may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

const FORGETS_MEMORY = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// Erases every event of each item, and every event that copies it, all in one transaction or none.
// It opens no words, so an item that can't be read can still be forgotten. nixie answers nothing
// while the transaction runs, so the page and the reset command ask for one item at a time.
export function buildForget(): Operation<
  MemoryScope,
  ForgetInput,
  z.infer<typeof forgottenOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      'Forgets memory items: erases every version of them and what was copied from them, and returns their IDs. It cannot be undone. When any of the items named changed since the page showed it, nothing is forgotten. Supply startedAtMs to forget one item at a time and count those left.',
    input: forgetInput,
    output: forgottenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    impact: () => FORGETS_MEMORY,
    describe: (input) => ({ sentence: formatSentence(input), fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      if ('all' in input) {
        if (input.startedAtMs === undefined) {
          const every = await readHeldItems(tx, null);
          const forgottenAll = await writeForgets(tx, [...every.keys()]);

          return done(forgottenAll);
        }

        const startedAtMs = input.startedAtMs ?? tx.nowMs;

        const oldest = await readOldestItem(tx, startedAtMs);

        const oldestIDs = oldest === null ? [] : [oldest.itemID];

        const forgottenOldest = await writeForgets(tx, oldestIDs);

        return done({
          ...forgottenOldest,
          left: { items: oldest?.itemsAfter ?? 0, startedAtMs },
        });
      }

      const itemIDs = [...new Set(input.items.map((item) => item.itemID))];

      const held = await readHeldItems(tx, itemIDs);

      const stale = collectStaleItems(input.items, held);

      if (stale.length > 0) {
        return refuse({
          kind: 'stale-items',
          message: `${stale.length} of these items changed since they were shown, so nothing was forgotten. Read them again.`,
          items: stale.map((itemID) => toItemID(itemID)),
        });
      }

      const forgotten = await writeForgets(tx, itemIDs);

      return done(forgotten);
    },
  };
}

function formatSentence(input: ForgetInput): string {
  if ('all' in input) {
    return input.startedAtMs === undefined
      ? 'Forget everything in memory, for good'
      : 'Forget the oldest item in memory, for good';
  }

  return input.items.length === 1
    ? 'Forget a memory item, for good'
    : `Forget ${input.items.length} memory items, for good`;
}

async function readHeldItems(
  tx: ReadTx<MemoryScope>,
  itemIDs: readonly string[] | null,
): Promise<ReadonlyMap<string, HeldItem>> {
  let select = tx.db
    .selectFrom('memory_item_items')
    .select(['item_id', 'version', 'is_retired'])
    .where('is_forgotten', '=', 0);

  if (itemIDs !== null) {
    select = select.where('item_id', 'in', itemIDs);
  }

  const rows = await select.execute();

  return new Map(
    rows.map((row) => [
      row.item_id,
      { version: row.version, state: row.is_retired === 1 ? 'retired' : 'active' },
    ]),
  );
}

async function writeForgets(
  tx: ApplyTx<MemoryScope, NoIntent>,
  itemIDs: readonly string[],
): Promise<z.infer<typeof forgottenOutput>> {
  let mayLeaveQuotes = false;

  for (const itemID of itemIDs) {
    const erased = await tx.forget({ type: MEMORY_ITEM_TYPE, id: itemID });

    mayLeaveQuotes ||= erased.mayLeaveQuotes === true;
  }

  return {
    kind: 'forgotten',
    itemIDs: itemIDs.map((itemID) => toItemID(itemID)),
    ...(mayLeaveQuotes ? { mayLeaveQuotes: true } : {}),
  };
}

interface OldestItem {
  readonly itemID: string;
  readonly itemsAfter: number;
}

// The oldest item remembered by this time, with how many come after it, or null when there is none.
async function readOldestItem(
  tx: ReadTx<MemoryScope>,
  untilMs: number,
): Promise<OldestItem | null> {
  const row = await tx.db
    .selectFrom('memory_item_items')
    .select((eb) => ['item_id', eb.fn.countAll<number>().over().as('items')])
    .where('is_forgotten', '=', 0)
    .where('created_at_ms', '<=', untilMs)
    .orderBy('created_at_ms')
    .orderBy('item_id')
    .limit(1)
    .executeTakeFirst();

  return row === undefined ? null : { itemID: row.item_id, itemsAfter: row.items - 1 };
}
