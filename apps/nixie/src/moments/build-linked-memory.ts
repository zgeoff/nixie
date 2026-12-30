import type { ModelWords } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { ActionOrigin, Actor, WiredRead } from '@heynixie/kernel';
import type { memory } from '@heynixie/memory';
import type { MomentOptions } from '@heynixie/moments';
import { z } from 'zod';
import { cutRecall } from './cut-recall.ts';
import { parseFirstLine } from './parse-first-line.ts';

interface LinkedMemoryNeeds {
  readonly isUser: (actor: Pick<Actor, 'id'>) => boolean;
  readonly words: Pick<ModelWords, 'resolveInput' | 'resolveOutput'>;
  readonly memory: Pick<ReturnType<typeof memory>, 'describeItem' | 'itemSearch' | 'readIsHidden'>;

  // whether an actor may read memory at all
  readonly readHasMemory: (wired: WiredRead, actor: Pick<Actor, 'id'>) => Promise<boolean>;
}

const ITEM_OUTPUT = z.toJSONSchema(z.object({ item: field.subject(['memory.item']) }), {
  io: 'output',
});

const shownItem = z.object({ item: z.string() });
const RECALL_TOOL = 'memory_recall';

// An imported tool use keeps the name that the tool had then.
const RECALL_TOOLS = new Set([RECALL_TOOL, 'memory.recall']);

const keptItem = z.looseObject({ itemID: z.string() });

const keptRecall = z.looseObject({
  items: z.array(keptItem).exactOptional(),
  lines: z.array(keptItem).exactOptional(),
});

// Memory as moments show it: each linked memory by the short ID that the user and the model share,
// and each kept recall as IDs, whose words the user reads as they are today.
export function buildLinkedMemory(needs: LinkedMemoryNeeds): NonNullable<MomentOptions['linked']> {
  return {
    describe: async (wired, action, item) => {
      if (!needs.isUser(action.actor)) {
        return null;
      }

      const reader = { threadID: null, wired, names: 'own' } as const;

      const shown = await needs.words.resolveOutput(ITEM_OUTPUT, { item }, reader);
      const words = await needs.memory.describeItem(wired, action, item);

      return { shortID: shownItem.parse(shown.value).item, words };
    },
    readIsHidden: async (wired, actor, item) => {
      const hasMemory = await needs.readHasMemory(wired, actor);

      return hasMemory ? needs.memory.readIsHidden(wired, actor, item) : true;
    },
    search: {
      encode: needs.memory.itemSearch.encode,
      read: async (wired, action, query, encoded) => {
        const hasMemory = await needs.readHasMemory(wired, action.actor);

        return hasMemory ? needs.memory.itemSearch.read(wired, action, query, encoded) : [];
      },
    },
    cutResult: (use) =>
      use.name === RECALL_TOOL && use.outcome === 'done' && use.result !== null
        ? cutRecall(use.result)
        : use.result,
    readResult: async (wired, action, use) => {
      if (use.result === null || !RECALL_TOOLS.has(use.name) || !needs.isUser(action.actor)) {
        return use.result;
      }

      const recall = keptRecall.safeParse(parseFirstLine(use.result));

      if (!recall.success) {
        return use.result;
      }

      const { items, lines, ...rest } = recall.data;

      return JSON.stringify({
        ...(items === undefined ? {} : { items: await readItems(needs, wired, action, items) }),
        ...(lines === undefined ? {} : { lines: await readItems(needs, wired, action, lines) }),
        ...rest,
      });
    },
  };
}

type KeptItem = z.infer<typeof keptItem>;

const itemInput = z.object({ item: field.id('memory.item') });
const ITEM_INPUT = z.toJSONSchema(itemInput, { io: 'input' });

// Each item with its words, or as it was kept when it was forgotten or can't be read.
async function readItems(
  needs: LinkedMemoryNeeds,
  wired: WiredRead,
  action: ActionOrigin,
  items: readonly KeptItem[],
): Promise<readonly KeptItem[]> {
  const read: KeptItem[] = [];

  for (const kept of items) {
    const resolved = await needs.words.resolveInput(ITEM_INPUT, { item: kept.itemID }, { wired });

    if (resolved.kind === 'invalid') {
      read.push(kept);
      continue;
    }

    const id = itemInput.parse(resolved.value).item;

    const text = await needs.memory.describeItem(wired, action, { type: 'memory.item', id });

    const worded = text === null ? kept : { ...kept, textNow: text };

    read.push(worded);
  }

  return read;
}
