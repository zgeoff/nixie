import { done, field } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { heldItemFields, requireReach } from '@heynixie/versions';
import type { Reach } from '@heynixie/versions';
import { z } from 'zod';
import {
  DEFAULT_RECALL_LIMIT,
  MAX_RECALL_CHARACTERS,
  MEMORY_SUBJECTS,
  READS_MEMORY,
  SURFACED_KIND,
} from '../../constants.ts';
import { recallInput } from '../../inputs/recall-input.ts';
import type { RecallInput } from '../../inputs/recall-input.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import type { LabelRow } from '../../items/read-label-rows.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { FoundItem, ItemLookup } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import { collectTopicCounts } from '../../topics/collect-topic-counts.ts';
import { isUnderTopic } from '../../topics/is-under-topic.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import { findReadingThread, writeSurfaced } from '../../usage/write-surfaced.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { addLinkedMoments } from './add-linked-moments.ts';
import { addLinkedNotes } from './add-linked-notes.ts';
import { cutRecalledItems } from './cut-recalled-items.ts';
import { readHitItems } from './read-hit-items.ts';
import { readRecalledItems } from './read-recalled-items.ts';
import { readSearchHits } from './read-search-hits.ts';

const recalledOutput = z.object({
  kind: z.literal('recalled'),
  items: z.array(recalledItemOutput),

  // the named items that were not found, or are forgotten
  missing: z.array(z.string()),

  // the short IDs of the items the answer had no room for
  leftOut: z.array(z.string()).optional(),
  searchMode: searchModeOutput.optional(),
  fallback: searchFallbackOutput.optional(),

  // the next page of a list, or null on the last
  after: z.string().nullable(),
});

const subjectOutput = z.enum(['owner', 'shared', 'self']);

const topicLine = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  gist: field.outsideText(),
  topic: field.outsideText(),
  subject: subjectOutput,
  version: z.int(),
  ...heldItemFields,

  // the agent that a note about itself is about, when that isn't you
  about: z.string().exactOptional(),
});

const topicOutput = z.object({
  kind: z.literal('topic'),
  lines: z.array(topicLine),
  total: z.int(),
  after: z.string().nullable(),
});

const topicCount = z.object({
  topic: field.outsideText(),
  subject: subjectOutput,
  about: z.string().exactOptional(),
  count: z.int(),
});

const topicsOutput = z.object({
  kind: z.literal('topics'),
  topics: z.array(topicCount),
  total: z.int(),
  after: z.string().nullable(),
});

const recallOutput = z.discriminatedUnion('kind', [recalledOutput, topicOutput, topicsOutput]);

type RecallOutput = z.infer<typeof recallOutput>;

// prepare encodes the query before the transaction. Named items come back in the order named,
// retired ones too; with no way to pick them, recall lists the newest items.
export function buildRecall(
  parts: MemoryParts,
): Operation<MemoryScope, RecallInput, RecallOutput, never, QueryVector | null> {
  return {
    description:
      "Recalls what you know about a topic, your self-notes included, and returns each item with its text, version and sources. Let it inform your answer and how you act. Use it when you half-remember something {{ owner.name }} said, when a detail from before would change your answer, and before you edit or retire an item. Answer from an item's own words, because a gist or an earlier summary leaves details out.",
    toolName: 'memory_recall',
    input: recallInput,
    output: recallOutput,
    content: ['query', 'topic'],
    recordsUse: [SURFACED_KIND],
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Recall memory', fields: [] }),
    prepare: (input) =>
      input.query === undefined || input.query.trim() === ''
        ? Promise.resolve(null)
        : parts.search.encodeQuery(input.query.trim()),
    apply: async (tx, input, vector) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      if (input.topic !== undefined) {
        const topicPage = await readTopicPage(tx, parts, { input, reach }, input.topic);

        return done(topicPage);
      }

      if (input.topics === true) {
        const topicsPage = await readTopicsPage(tx, parts, { input, reach });

        return done(topicsPage);
      }

      const { reason, beyondLimit, ...recalled } = await readRecalled(
        tx,
        parts,
        { input, reach },
        vector,
      );

      const noted = await addLinkedNotes(tx, parts, tx.action, recalled.items);
      const items = await addLinkedMoments(tx, parts, tx.action, noted);

      const cut = parts.isOwner(tx.action.actor)
        ? { items, leftOut: [] }
        : cutRecalledItems(items, MAX_RECALL_CHARACTERS);

      await writeSurfaced(tx, parts, {
        items: cut.items,
        reason,
        threadID: findReadingThread(tx.action),
      });

      const leftOut = [...cut.leftOut, ...beyondLimit];

      return done({
        kind: 'recalled',
        ...recalled,
        items: cut.items,
        ...(leftOut.length === 0 ? {} : { leftOut }),
      } as const);
    },
  };
}

interface Asked {
  readonly input: RecallInput;
  readonly reach: Reach;
}

async function readTopicPage(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  asked: Asked,
  topic: string,
): Promise<RecallOutput> {
  const input = asked.input;

  const rows = await readRows(tx, parts, asked);

  const held = rows
    .filter((row) => row.state === 'active' && isUnderTopic(row.topic, topic))
    .toSorted(
      (left, right) =>
        MEMORY_SUBJECTS.indexOf(left.subject) - MEMORY_SUBJECTS.indexOf(right.subject),
    );

  const page = cutPage(held, input.after, parts.index.topicPage);

  return {
    kind: 'topic',
    lines: page.entries.map((row) => ({
      itemID: toItemID(row.itemID),
      shortID: row.shortID,
      gist: row.gist,
      topic: row.topic,
      subject: row.subject,
      version: row.version,
      agentID: row.agentID,
      isSystem: row.isSystem,
      ...(row.aboutName === null ? {} : { about: row.aboutName }),
    })),
    total: held.length,
    after: page.after,
  };
}

async function readRows(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  asked: Asked,
): Promise<readonly LabelRow[]> {
  const subjects = asked.input.subjects;

  const rows = await readLabelRows(tx, parts, { reach: asked.reach, whose: asked.input.whose });

  return subjects === undefined ? rows : rows.filter((row) => subjects.includes(row.subject));
}

interface Page<Entry> {
  readonly entries: readonly Entry[];
  readonly after: string | null;
}

function cutPage<Entry>(
  all: readonly Entry[],
  after: string | undefined,
  size: number,
): Page<Entry> {
  const start = after === undefined ? 0 : Number(after);
  const end = start + size;

  return { entries: all.slice(start, end), after: end < all.length ? String(end) : null };
}

async function readTopicsPage(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  asked: Asked,
): Promise<RecallOutput> {
  const input = asked.input;

  const rows = await readRows(tx, parts, asked);

  const active = rows.filter((row) => row.state === 'active');
  const counts = collectTopicCounts(active);
  const page = cutPage(counts, input.after, parts.index.topicPage);

  return {
    kind: 'topics',
    topics: page.entries.map((count) => ({ ...count })),
    total: counts.length,
    after: page.after,
  };
}

interface Recalled extends Omit<z.infer<typeof recalledOutput>, 'kind' | 'leftOut'> {
  // An item that was listed or named didn't come up by itself.
  readonly reason: 'search' | 'named';

  // the short IDs of the named items that the asked limit left no room for
  readonly beyondLimit: readonly string[];
}

type Tx = ApplyTx<MemoryScope, NoIntent>;

function readRecalled(
  tx: Tx,
  parts: MemoryParts,
  asked: Asked,
  vector: QueryVector | null,
): Promise<Recalled> {
  const input = asked.input;

  if (input.itemIDs !== undefined) {
    return readNamedItems(tx, parts, asked, input.itemIDs);
  }

  return vector === null || input.query === undefined
    ? readListedItems(tx, parts, asked)
    : readSearchedItems(tx, parts, asked, { text: input.query.trim(), vector });
}

async function readNamedItems(
  tx: Tx,
  parts: MemoryParts,
  asked: Asked,
  named: readonly string[],
): Promise<Recalled> {
  const input = asked.input;
  const names = [...new Set(named)];

  const lookups = await readMemoryItems(tx, parts, names, asked.reach);

  const narrowed =
    input.whose === undefined
      ? null
      : await readHeldMemory(tx, parts, { reach: asked.reach, whose: input.whose, itemIDs: names });

  const isShown = (lookup: ItemLookup): lookup is FoundItem =>
    lookup.kind === 'found' && narrowed?.has(lookup.item.item.id) !== false;

  const found = lookups.filter((lookup) => isShown(lookup));
  const limit = input.limit ?? found.length;

  const items = await readRecalledItems(
    tx,
    parts,
    found.slice(0, limit),
    toShape(tx.action, input),
  );

  return {
    reason: 'named',
    items,
    beyondLimit: found.slice(limit).map((lookup) => lookup.item.shortID),
    missing: names.filter((_name, index) => {
      const lookup = lookups[index];

      return lookup === undefined || !isShown(lookup);
    }),
    after: null,
  };
}

function toShape(action: ActionOrigin, input: RecallInput) {
  return { action, includeHistory: input.includeHistory === true, describesSources: true };
}

async function readListedItems(tx: Tx, parts: MemoryParts, asked: Asked): Promise<Recalled> {
  const input = asked.input;
  const limit = input.limit ?? DEFAULT_RECALL_LIMIT;
  const beforeSeq = input.after === undefined ? Number.POSITIVE_INFINITY : Number(input.after);

  const rows = await readRows(tx, parts, asked);

  const listed = rows.filter(
    (row) =>
      (input.includeRetired === true || row.state === 'active') && row.createdSeq < beforeSeq,
  );

  const page = listed.slice(0, limit);

  const lookups = await readMemoryItems(
    tx,
    parts,
    page.map((row) => row.itemID),
    asked.reach,
  );

  const items: RecalledItem[] = await readRecalledItems(
    tx,
    parts,
    lookups,
    toShape(tx.action, input),
  );

  return {
    reason: 'named',
    items,
    beyondLimit: [],
    missing: [],
    after: listed.length > limit ? String(page.at(-1)?.createdSeq) : null,
  };
}

interface Search {
  readonly text: string;
  readonly vector: QueryVector;
}

async function readSearchedItems(
  tx: Tx,
  parts: MemoryParts,
  asked: Asked,
  search: Search,
): Promise<Recalled> {
  const input = asked.input;

  const found = await readSearchHits(tx, parts, {
    ...search,
    reach: asked.reach,
    whose: input.whose,
    limit: input.limit ?? DEFAULT_RECALL_LIMIT,
    subjects: input.subjects,
  });

  const items = await readHitItems(tx, parts, found.hits, {
    ...toShape(tx.action, input),
    reach: asked.reach,
  });

  return {
    reason: 'search',
    items,
    beyondLimit: [],
    missing: [],
    searchMode: found.mode,
    ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
    after: null,
  };
}
