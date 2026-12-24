import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { z } from 'zod';
import {
  DEFAULT_MIN_SIMILARITY,
  DEFAULT_RECALL_LIMIT,
  MEMORY_ITEM_TYPE,
  MEMORY_SUBJECTS,
  READS_MEMORY,
} from '../../constants.ts';
import { recallInput } from '../../inputs/recall-input.ts';
import type { RecallInput } from '../../inputs/recall-input.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { readHitItems } from './read-hit-items.ts';
import { readRecalledItem } from './read-recalled-item.ts';
import { readVisibleItems } from './read-visible-items.ts';

const recallOutput = z.object({
  kind: z.literal('recalled'),
  items: z.array(recalledItemOutput),

  // the named items that were not found, or are forgotten
  missing: z.array(z.string()),
  searchMode: searchModeOutput.optional(),
  fallback: searchFallbackOutput.optional(),
});

type RecallOutput = z.infer<typeof recallOutput>;

// prepare encodes the query before the transaction. Named items come back in the order named,
// retired ones too; with neither a query nor names, recall lists the newest items.
export function buildRecall(
  parts: MemoryParts,
): Operation<MemoryScope, RecallInput, RecallOutput, never, QueryVector | null> {
  return {
    description:
      'Recalls what you know about a topic, your self-notes included, by the words and the meaning of a query, or reads the items you name. Returns each item with its text, labels, version, sources and whether it is pinned. Let it inform your answer and how you act. Use it before you answer from memory, and before you edit, retire or pin an item. A query searches only items in use; name an item to read a retired one. It returns at most 50 items.',
    toolName: 'memory_recall',
    input: recallInput,
    output: recallOutput,
    content: ['query'],
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Recall memory', fields: [] }),
    sources: (output) => output.items.map((item) => ({ type: MEMORY_ITEM_TYPE, id: item.itemID })),
    prepare: (input) =>
      input.query === undefined || input.query.trim() === ''
        ? Promise.resolve(null)
        : parts.search.encodeQuery(input.query.trim()),
    apply: async (tx, input, vector) => {
      const limit = input.limit ?? DEFAULT_RECALL_LIMIT;
      const includeHistory = input.includeHistory === true;

      if (input.items !== undefined) {
        const named = await readNamedItems(tx, parts, {
          names: input.items,
          limit,
          includeHistory,
        });

        return done(named);
      }

      if (vector !== null && input.query !== undefined) {
        const searched = await readSearchedItems(tx, parts, {
          text: input.query.trim(),
          vector,
          limit,
          includeHistory,
          ...(input.subjects === undefined ? {} : { subjects: input.subjects }),
        });

        return done(searched);
      }

      const listed = await readListedItems(tx, parts, input);

      return done({ kind: 'recalled', items: listed, missing: [] } as const);
    },
  };
}

interface NamedRead {
  readonly names: readonly string[];
  readonly limit: number;
  readonly includeHistory: boolean;
}

async function readNamedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  read: NamedRead,
): Promise<RecallOutput> {
  const items: RecalledItem[] = [];
  const missing: string[] = [];
  const names = [...new Set(read.names)];

  const lookups = await readMemoryItems(tx, parts.items, names);

  for (const [index, name] of names.entries()) {
    const lookup = lookups[index];

    if (lookup?.kind !== 'found') {
      missing.push(name);
    } else if (items.length < read.limit) {
      const item = await readRecalledItem(tx, parts.items, lookup, {
        includeHistory: read.includeHistory,
      });

      items.push(item);
    }
  }

  return { kind: 'recalled', items, missing };
}

interface SearchRead {
  readonly text: string;
  readonly vector: QueryVector;
  readonly limit: number;
  readonly includeHistory: boolean;
  readonly subjects?: RecallInput['subjects'];
}

async function readSearchedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  read: SearchRead,
): Promise<RecallOutput> {
  const visible = await readVisibleItems(tx, {
    nowMs: tx.nowMs,
    ...(read.subjects === undefined ? {} : { subjects: read.subjects }),
  });

  const found = parts.search.readHits({
    text: read.text,
    query: read.vector,
    limit: read.limit,
    minSimilarity: DEFAULT_MIN_SIMILARITY,
    isVisible: (subject) => visible.has(subject.id),
  });

  const items = await readHitItems(tx, parts, found.hits, read.includeHistory);

  return {
    kind: 'recalled',
    items,
    missing: [],
    searchMode: found.mode,
    ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
  };
}

async function readListedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: RecallInput,
): Promise<RecalledItem[]> {
  const limit = input.limit ?? DEFAULT_RECALL_LIMIT;

  const subjects = new Set(input.subjects ?? MEMORY_SUBJECTS);

  const state = input.includeRetired === true ? 'any' : 'active';

  const heads = await parts.items.list(tx, { state });

  const items: RecalledItem[] = [];

  // One at a time, because the read stops at the limit and opens no item past it.
  for (const head of heads) {
    if (items.length >= limit) {
      break;
    }

    const lookup = await readMemoryItem(tx, parts.items, head.item.id);

    if (lookup.kind === 'found' && subjects.has(lookup.item.body.subject)) {
      const item = await readRecalledItem(tx, parts.items, lookup, {
        includeHistory: input.includeHistory === true,
      });

      items.push(item);
    }
  }

  return items;
}
