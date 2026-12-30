import type { ActionOrigin, ReadTx, SubjectID, SubjectRef } from '@heynixie/kernel';
import { ACTION_SOURCE_TYPE, MEMORY_ITEM_TYPE } from '../../constants.ts';
import { sourceField } from '../../inputs/content-fields.ts';
import { makeHiddenProbe } from '../../items/make-hidden-probe.ts';
import type { FoundItem, ItemLookup } from '../../items/read-memory-items.ts';
import { readShownSources } from '../../items/read-shown-sources.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type {
  FactsTable,
  HistoryVersion,
  ItemSearch,
  MemoryScope,
  RecalledItem,
  ShownSource,
  UsageTable,
} from '../../types.ts';
import { formatUsage } from '../../usage/format-usage.ts';
import { readUsage } from '../../usage/read-usage.ts';
import type { MemoryParts } from '../types.ts';
import { readStateChanges } from './read-state-changes.ts';

export interface RecallShape {
  readonly action: ActionOrigin | null;
  readonly includeHistory: boolean;

  // Whether each source comes with its words. A turn's context needs only what kind it is, which for
  // an action is the name of its tool.
  readonly describesSources: boolean;

  // How well each item matched, in the order of the items.
  readonly searches?: readonly ItemSearch[];
}

// Each item that was found, as recall shows it, in the order given. A cited subject that is gone
// shows as forgotten, and the item stays.
export async function readRecalledItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  lookups: readonly ItemLookup[],
  shape: RecallShape,
): Promise<RecalledItem[]> {
  const usage = await readUsage(
    tx,
    lookups.flatMap((lookup) => (lookup.kind === 'found' ? [lookup.item.item.id] : [])),
  );

  const readSources = makeSourceReader(tx, parts, shape);
  const items: RecalledItem[] = [];

  for (const [index, lookup] of lookups.entries()) {
    if (lookup.kind === 'found') {
      const item = await readRecalledItem(tx, parts, lookup, {
        shape,
        usage: usage.get(lookup.item.item.id) ?? null,
        search: shape.searches?.[index] ?? null,
        readSources,
      });

      items.push(item);
    }
  }

  return items;
}

type SourceReader = (sources: readonly SubjectRef[]) => Promise<ShownSource[]>;

// Reads each source once, because the items of one read often came from the same message.
function makeSourceReader(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  shape: RecallShape,
): SourceReader {
  const held = new Map<string, ShownSource>();

  return async (sources) => {
    const shown: ShownSource[] = [];

    for (const source of sources) {
      const key = `${source.type}/${source.id}`;
      let read = held.get(key);

      read ??= await readSource(tx, parts, source, shape);

      held.set(key, read);
      shown.push(read);
    }

    return shown;
  };
}

async function readSource(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  source: SubjectRef,
  shape: RecallShape,
): Promise<ShownSource> {
  const [described] =
    shape.action !== null && (shape.describesSources || source.type === ACTION_SOURCE_TYPE)
      ? await readShownSources(tx, parts, [source], shape.action)
      : [];

  const isHidden =
    described === undefined && shape.action !== null
      ? await makeHiddenProbe(tx, parts, shape.action.actor)(source)
      : false;

  if (isHidden) {
    return { source: null, hiddenType: source.type, isForgotten: false, words: null };
  }

  return (
    described ?? {
      source: sourceField.parse(source),
      isForgotten: await tx.readIsErased(source),
      words: null,
    }
  );
}

interface ItemExtras {
  readonly shape: RecallShape;
  readonly usage: UsageTable | null;
  readonly search: ItemSearch | null;
  readonly readSources: SourceReader;
}

async function readRecalledItem(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  found: FoundItem,
  extras: ItemExtras,
): Promise<RecalledItem> {
  const shape = extras.shape;
  const item = found.item;
  const body = item.body;
  const readSources = extras.readSources;

  return {
    itemID: toItemID(item.item.id),
    shortID: item.shortID,
    version: item.version,
    wordsVersion: found.facts.words_version,
    state: item.state,
    subject: body.subject,
    agentID: found.held.agentID,
    isSystem: found.held.isSystem,
    ...(found.aboutName === null ? {} : { about: found.aboutName }),
    ...(found.writerName === null ? {} : { writerName: found.writerName }),
    provenance: found.facts.provenance,
    text: body.text,
    gist: body.gist,
    topic: body.topic,
    triggers: [...body.triggers],
    untilMs: body.untilMs,
    createdAtMs: found.createdAtMs,
    editedAtMs: found.editedAtMs,
    ...toShownWriter(found.facts),
    isApproved: found.facts.is_approved === 1,
    usage: formatUsage(extras.usage, tx.nowMs),
    sources: await readSources(body.sources),
    ...(body.quote === undefined ? {} : { quote: body.quote }),
    ...(extras.search === null ? {} : { search: extras.search }),
    ...(shape.includeHistory
      ? {
          history: await readHistory(tx, parts, found, readSources),
          stateChanges: await readStateChanges(tx, item.item.id),
        }
      : {}),
  };
}

function toShownWriter(facts: FactsTable): Pick<RecalledItem, 'writtenBy' | 'threadID' | 'model'> {
  return {
    writtenBy: facts.is_by_owner === 1 ? 'owner' : 'assistant',
    threadID: facts.thread_id === null ? null : toThreadID(facts.thread_id),
    model: facts.model,
  };
}

// The projection keeps the ID of a thread as plain text.
function toThreadID(id: string): SubjectID<'threads.thread'> | null {
  return isThreadID(id) ? id : null;
}

function isThreadID(id: string): id is SubjectID<'threads.thread'> {
  return id !== '';
}

// The versions before the item's first one were removed before it arrived here.
async function readHistory(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  found: FoundItem,
  readSources: SourceReader,
): Promise<HistoryVersion[]> {
  const subject = { type: MEMORY_ITEM_TYPE, id: found.item.item.id };

  const heads = await parts.items.history(tx, subject);

  const rows = await tx.db
    .selectFrom('memory_facts')
    .selectAll()
    .where('item_id', '=', subject.id)
    .execute();

  const factsOf = new Map(rows.map((row) => [row.version, row]));

  const removed: HistoryVersion[] = Array.from(
    { length: found.item.firstVersion - 1 },
    (_unused, index) => ({ version: index + 1, isRemoved: true }),
  );

  const kept: HistoryVersion[] = [];

  for (const [index, head] of heads.entries()) {
    const read = head.isForgotten ? null : await parts.items.read(tx, subject, head.version);
    const body = read?.kind === 'found' ? read.item.body : null;
    const facts = factsOf.get(head.version);

    const writer =
      facts === undefined ? { writtenBy: null, threadID: null, model: null } : toShownWriter(facts);

    kept.push({
      version: head.version,
      isRemoved: false,
      atMs: head.atMs,
      actorID: head.actorID,
      text: body?.text ?? null,
      gist: body?.gist ?? null,
      topic: body?.topic ?? null,
      untilMs: body?.untilMs ?? null,
      ...writer,
      sources: await readSources(body?.sources ?? []),
      ...(body?.quote === undefined ? {} : { quote: body.quote }),
      replacedBy: heads[index + 1]?.version ?? null,
    });
  }

  return [...removed, ...kept];
}
