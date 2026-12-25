import { done, field } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { z } from 'zod';
import {
  DEFAULT_MIN_SIMILARITY,
  DEFAULT_RECALL_LIMIT,
  MAX_RECALL_CHARACTERS,
  MEMORY_ITEM_TYPE,
  MEMORY_SUBJECTS,
  READS_MEMORY,
  SURFACED_KIND,
} from '../../constants.ts';
import { toPlainMarks } from '../../context/to-plain-marks.ts';
import { recallInput } from '../../inputs/recall-input.ts';
import type { RecallInput } from '../../inputs/recall-input.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import type { LabelRow } from '../../items/read-label-rows.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import { collectTopicCounts } from '../../topics/collect-topic-counts.ts';
import { isUnderTopic } from '../../topics/is-under-topic.ts';
import type { MemoryScope, MemorySubject, RecalledItem } from '../../types.ts';
import { findReadingThread, writeSurfaced } from '../../usage/write-surfaced.ts';
import { OUTSIDE_LABELS, OWN_LABELS } from '../constants.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { cutRecalledItems } from './cut-recalled-items.ts';
import { readHitItems } from './read-hit-items.ts';
import { readRecalledItems } from './read-recalled-items.ts';
import { readVisibleItems } from './read-visible-items.ts';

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
  subject: subjectOutput,
  isPinned: z.boolean(),
  version: z.int(),
});

const shownTopicLine = z.discriminatedUnion('provenance', [
  topicLine.extend(OWN_LABELS),
  topicLine.extend(OUTSIDE_LABELS),
]);

const topicOutput = z.object({
  kind: z.literal('topic'),
  lines: z.array(shownTopicLine),
  total: z.int(),
  after: z.string().nullable(),
});

// A topic's name is from elsewhere when any item under it is.
const topicCount = z.object({ subject: subjectOutput, count: z.int() });

const shownTopicCount = z.discriminatedUnion('provenance', [
  topicCount.extend({ provenance: OWN_LABELS.provenance, topic: OWN_LABELS.topic }),
  topicCount.extend({ provenance: OUTSIDE_LABELS.provenance, topic: OUTSIDE_LABELS.topic }),
]);

const topicsOutput = z.object({
  kind: z.literal('topics'),
  topics: z.array(shownTopicCount),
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
      "Recalls what you know about a topic, your self-notes included, and returns each item with its text, version, sources and whether it is pinned. Let it inform your answer and how you act. Use it when you half-remember something {{ owner.name }} said, when a detail from before would change your answer, and before you edit, retire or pin an item. Answer from an item's own words, because a gist or an earlier summary leaves details out.",
    toolName: 'memory_recall',

    // A rule judges the topic as memory files it, whatever its case.
    input: recallInput.overwrite((input) =>
      input.topic === undefined
        ? input
        : { ...input, topic: pickTopicSpelling(input.topic, parts.labels.listTopics()) },
    ),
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
      if (input.topic !== undefined) {
        const topicPage = await readTopicPage(tx, parts, input, input.topic);

        return done(topicPage);
      }

      if (input.topics === true) {
        const topicsPage = await readTopicsPage(tx, parts, input);

        return done(topicsPage);
      }

      const { reason, beyondLimit, ...recalled } = await readRecalled(tx, parts, input, vector);

      const cut = parts.isOwner(tx.action.actor)
        ? { items: recalled.items, leftOut: [] }
        : cutRecalledItems(recalled.items, MAX_RECALL_CHARACTERS);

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

async function readTopicPage(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: RecallInput,
  topic: string,
): Promise<RecallOutput> {
  const rows = await readRows(tx, parts, input.subjects);

  const held = rows
    .filter((row) => row.state === 'active' && isShownUnder(row.topic, topic))
    .toSorted(
      (left, right) =>
        MEMORY_SUBJECTS.indexOf(left.subject) - MEMORY_SUBJECTS.indexOf(right.subject),
    );

  const page = cutPage(held, input.after, parts.index.topicPage);

  // Opens the words it shows, so a forget of an item finds this answer.
  await parts.items.readMany(
    tx,
    page.entries.map((row) => ({ type: MEMORY_ITEM_TYPE, id: row.itemID })),
  );

  return {
    kind: 'topic',
    lines: page.entries.map((row) => ({
      itemID: toItemID(row.itemID),
      shortID: row.shortID,
      provenance: row.provenance,
      gist: row.gist,
      topic: row.topic,
      subject: row.subject,
      isPinned: row.isPinned,
      version: row.version,
    })),
    total: held.length,
    after: page.after,
  };
}

async function readRows(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  subjects: readonly MemorySubject[] | undefined,
): Promise<readonly LabelRow[]> {
  const rows = await readLabelRows(tx, parts.labels);

  return subjects === undefined ? rows : rows.filter((row) => subjects.includes(row.subject));
}

// The assistant may name a topic as the index showed it, with its marks replaced.
function isShownUnder(held: string, topic: string): boolean {
  return isUnderTopic(toPlainMarks(held), toPlainMarks(topic));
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
  input: RecallInput,
): Promise<RecallOutput> {
  const rows = await readRows(tx, parts, input.subjects);

  const counts = collectTopicCounts(rows.filter((row) => row.state === 'active'));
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
  input: RecallInput,
  vector: QueryVector | null,
): Promise<Recalled> {
  if (input.itemIDs !== undefined) {
    return readNamedItems(tx, parts, input, input.itemIDs);
  }

  return vector === null || input.query === undefined
    ? readListedItems(tx, parts, input)
    : readSearchedItems(tx, parts, input, { text: input.query.trim(), vector });
}

async function readNamedItems(
  tx: Tx,
  parts: MemoryParts,
  input: RecallInput,
  named: readonly string[],
): Promise<Recalled> {
  const names = [...new Set(named)];

  const lookups = await readMemoryItems(tx, parts.items, names);

  const found = lookups.filter((lookup) => lookup.kind === 'found');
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
    missing: names.filter((_name, index) => lookups[index]?.kind !== 'found'),
    after: null,
  };
}

function toShape(action: ActionOrigin, input: RecallInput) {
  return { action, includeHistory: input.includeHistory === true, describesSources: true };
}

async function readListedItems(tx: Tx, parts: MemoryParts, input: RecallInput): Promise<Recalled> {
  const limit = input.limit ?? DEFAULT_RECALL_LIMIT;
  const beforeSeq = input.after === undefined ? Number.POSITIVE_INFINITY : Number(input.after);

  const rows = await readRows(tx, parts, input.subjects);

  const listed = rows.filter(
    (row) =>
      (input.includeRetired === true || row.state === 'active') && row.createdSeq < beforeSeq,
  );

  const page = listed.slice(0, limit);

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    page.map((row) => row.itemID),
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
  input: RecallInput,
  search: Search,
): Promise<Recalled> {
  const visible = await readVisibleItems(tx, {
    nowMs: tx.nowMs,
    ...(input.subjects === undefined ? {} : { subjects: input.subjects }),
  });

  const found = parts.search.readHits({
    text: search.text,
    query: search.vector,
    limit: input.limit ?? DEFAULT_RECALL_LIMIT,
    minSimilarity: DEFAULT_MIN_SIMILARITY,
    isVisible: (subject) => visible.has(subject.id),
  });

  const items = await readHitItems(tx, parts, found.hits, toShape(tx.action, input));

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
