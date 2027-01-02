import { done, field, refuse } from '@heynixie/kernel';
import type { ApplyTx, DescriptionField, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import { requireReach } from '@heynixie/versions';
import type { Reach } from '@heynixie/versions';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { forgetInput, memoryInventory } from '../../inputs/forget-input.ts';
import type { ForgetInput, ShownItem } from '../../inputs/forget-input.ts';
import { buildInventory } from '../../items/build-inventory.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal } from '../written-output.ts';
import { collectStaleItems } from './collect-stale-items.ts';
import type { HeldItem } from './collect-stale-items.ts';
import { UNSEEN_ITEM } from './constants.ts';

const forgottenOutput = z.object({
  kind: z.literal('forgotten'),
  itemIDs: z.array(field.id('memory.item')),

  // what a forget of everything has still to do, and what its next call takes
  left: z
    .object({
      items: z.int(),
      startedAtMs: field.time(),
      inventory: memoryInventory.exactOptional(),
    })
    .exactOptional(),
});

const FORGETS_MEMORY = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

// Erases every version of the selected items in one transaction.
// It opens no words, so an item that can't be read can still be forgotten. nixie answers nothing
// while the transaction runs, so the page and the reset command ask for one item at a time.
export function buildForget(
  parts: MemoryParts,
): Operation<
  MemoryScope,
  ForgetInput,
  z.infer<typeof forgottenOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      'Forgets memory items: erases every version of them and returns their IDs. Other records and conversations stay. It cannot be undone. When any of the items named changed since the page showed it, nothing is forgotten. Supply startedAtMs to forget one item at a time and count those left.',
    input: forgetInput,
    output: forgottenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    impact: () => FORGETS_MEMORY,
    describe: async (input, tx) => ({
      sentence: formatSentence(input),
      fields: 'all' in input ? [] : await readForgottenFields(tx, parts, input.items),
    }),
    sources: () => [],
    check: async (input, tx) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      const refusal =
        'all' in input ? null : await readForgetRefusal(tx, parts, { reach, items: input.items });

      return refusal === null ? undefined : refuse(refusal);
    },
    apply: async (tx, input) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      if ('all' in input) {
        // An agent forgets what it made, and the user everything.
        const owned = await readHeldMemory(tx, parts, { reach });

        const own = new Set([...owned].flatMap(([id, item]) => (item.isOwn ? [id] : [])));

        const expected = input.expectedInventory;

        const checked =
          expected === undefined && input.startedAtMs !== undefined
            ? null
            : await readHeldItems(tx, null);

        if (checked !== null && expected !== undefined) {
          const current = buildRemainingInventory(checked, own, null);

          if (current.active !== expected.active || current.retired !== expected.retired) {
            return refuse({
              kind: 'stale-items',
              message: 'Memory changed since the count. Count it again before forgetting more.',
            });
          }
        }

        if (input.startedAtMs === undefined && checked !== null) {
          const ownIDs = [...checked.keys()].filter((id) => own.has(id));

          const forgottenAll = await writeForgets(tx, ownIDs);

          return done(forgottenAll);
        }

        const startedAtMs = input.startedAtMs ?? tx.nowMs;

        const oldest = await readOldestItem(tx, startedAtMs, own);

        const oldestIDs = oldest === null ? [] : [oldest.itemID];

        const forgottenOldest = await writeForgets(tx, oldestIDs);

        return done({
          ...forgottenOldest,
          left: {
            items: oldest?.itemsAfter ?? 0,
            startedAtMs,
            ...(checked === null
              ? {}
              : { inventory: buildRemainingInventory(checked, own, oldest?.itemID ?? null) }),
          },
        });
      }

      const refusal = await readForgetRefusal(tx, parts, { reach, items: input.items });

      if (refusal !== null) {
        return refuse(refusal);
      }

      const forgotten = await writeForgets(tx, listItemIDs(input.items));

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

// A line of the card for each item, with its short ID, which tells apart two of the same gist.
async function readForgottenFields(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  items: readonly ShownItem[],
): Promise<readonly DescriptionField[]> {
  // Only the user reads a card.
  const lookups = await readMemoryItems(tx, parts, listItemIDs(items), { kind: 'every' });

  return lookups.map((lookup) => {
    if (lookup.kind !== 'found') {
      return { label: 'Memory', value: UNSEEN_ITEM };
    }

    const item = lookup.item;
    const words = item.body.gist === '' ? item.body.text : item.body.gist;

    return { label: 'Memory', value: `${item.shortID}: ${words}` };
  });
}

function listItemIDs(items: readonly ShownItem[]): readonly string[] {
  return [...new Set(items.map((item) => item.itemID))];
}

interface NamedItems {
  readonly reach: Reach;
  readonly items: readonly ShownItem[];
}

// Why the named items can't be forgotten, or null when each is current and the caller's to forget.
async function readForgetRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  named: NamedItems,
): Promise<MemoryRefusal | null> {
  const itemIDs = listItemIDs(named.items);

  const reachable = await readHeldMemory(tx, parts, { reach: named.reach, itemIDs });
  const rows = await readHeldItems(tx, itemIDs);

  const held = new Map([...rows].filter(([id]) => reachable.has(id)));

  const stale = collectStaleItems(named.items, held);

  if (stale.length > 0) {
    return {
      kind: 'stale-items',
      message: `${stale.length} of these items changed since they were shown, so nothing was forgotten. Read them again.`,
      items: stale.map((itemID) => toItemID(itemID)),
    };
  }

  const others = itemIDs.filter((itemID) => reachable.get(itemID)?.isOwn !== true);

  if (others.length > 0) {
    return {
      kind: 'not-own',
      message:
        'Only the agent that made an item, or the user, can forget it, so nothing was forgotten.',
      items: others.map((itemID) => toItemID(itemID)),
    };
  }

  return null;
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

function buildRemainingInventory(
  held: ReadonlyMap<string, HeldItem>,
  own: ReadonlySet<string>,
  removed: string | null,
) {
  const remaining = [...held].flatMap(([itemID, item]) =>
    itemID !== removed && own.has(itemID) ? [{ itemID, ...item }] : [],
  );

  return {
    active: buildInventory(remaining.filter((item) => item.state === 'active')),
    retired: buildInventory(remaining.filter((item) => item.state === 'retired')),
  };
}

async function writeForgets(
  tx: ApplyTx<MemoryScope, NoIntent>,
  itemIDs: readonly string[],
): Promise<z.infer<typeof forgottenOutput>> {
  for (const itemID of itemIDs) {
    await tx.forget({ type: MEMORY_ITEM_TYPE, id: itemID });
  }

  return {
    kind: 'forgotten',
    itemIDs: itemIDs.map((itemID) => toItemID(itemID)),
  };
}

interface OldestItem {
  readonly itemID: string;
  readonly itemsAfter: number;
}

// The oldest of the caller's items remembered by this time, with how many come after it, or null when
// there is none.
async function readOldestItem(
  tx: ReadTx<MemoryScope>,
  untilMs: number,
  own: ReadonlySet<string>,
): Promise<OldestItem | null> {
  const rows = await tx.db
    .selectFrom('memory_item_items')
    .select('item_id')
    .where('is_forgotten', '=', 0)
    .where('created_at_ms', '<=', untilMs)
    .orderBy('created_at_ms')
    .orderBy('item_id')
    .execute();

  const held = rows.filter((row) => own.has(row.item_id));
  const [oldest] = held;

  return oldest === undefined ? null : { itemID: oldest.item_id, itemsAfter: held.length - 1 };
}
