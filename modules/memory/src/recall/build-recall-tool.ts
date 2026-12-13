import type { Clock } from '@heynixie/clock';
import type { JSONObject } from '@heynixie/log/records';
import type { MemoryLineOptions, NextVersion } from '@heynixie/sessions/memory';
import { renderMemoryLine } from '@heynixie/sessions/memory';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolCall, ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { recallPageLimitBytes } from '@heynixie/wire/text';
import type { z } from 'zod';
import type { StartedMemoryStore } from '../memory/start-memory-store';
import type { MomentLink } from '../moment/read-moment-links';
import type { MomentStore } from '../moment/store/build-moment-store';
import type {
  ItemIDStore,
  LinkedNote,
  RecallOmitted,
  RecallRequest,
  RecallResult,
  RecalledItem,
  RecalledVersion,
} from '../types';
import { buildUsageReport } from '../usage/build-usage-report';
import { formatUsageLine } from '../usage/format-usage-line';
import type { MemoryUsage } from '../usage/types';
import { buildHiddenUUIDs } from '../utils/build-hidden-uuids';
import { readItemIDs } from '../utils/item/read-item-ids';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { recallInputSchema } from './recall-input-schema';
import { recallLimits } from './recall-limits';
import { recallOutputSchema } from './recall-output-schema';
import { runTopicCall } from './run-topic-call';

export interface RecallLineOptions {
  readonly readLinkedNotes?: (itemID: string, limit: number) => Promise<readonly LinkedNote[]>;
  readonly ownerName: string;
  readonly defaultZone: string;
  readonly clock: Pick<Clock, 'now'>;
}

type RecallDependencies = Pick<
  StartedMemoryStore,
  'recall' | 'readTopicLines' | 'readTopicCounts' | 'readUsage' | 'readSavedTimes'
> &
  Pick<ItemIDStore, 'readItemIDMap'> & { readonly moments: Pick<MomentStore, 'readLinks'> };

export function buildRecallTool(
  memory: RecallDependencies,
  options: RecallLineOptions,
): ToolDefinition {
  return defineTool({
    name: 'memory.recall',
    loaded: true,
    description:
      'Recalls what you know about a topic, your self-notes included, and returns each memory ' +
      'item word for word with its ID, version and date. Let it inform your answer and how you ' +
      'act. Use it when you half-remember something {{ owner.name }} said, or when a detail from ' +
      'before would change your answer. For your own longer thinking, use notebook.find. Answer ' +
      "from the items' own words, because a gist or an earlier summary leaves details out. When " +
      'the reason behind a fact matters, read the moment its item links to with moment.read. ' +
      'When an item comes from a photo in this conversation, open it with log.read_image. ' +
      'If you have notebook.read, each item shows up to 25 links in notes. Pass a note ID ' +
      'to notebook.read to open it. notesCut is true when more links exist.',
    input: recallInputSchema,
    output: recallOutputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: ['query'],
      results: {
        items: 'untrusted',
        lines: 'untrusted',
        topics: 'untrusted',
        next: 'owner_data',
        searched: 'owner_data',
        leftOut: 'owner_data',
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['query']),
    run: (call, context) =>
      runRecallCall(memory, options, {
        call,
        thread: context.run.thread,
        callSequence: context.callSequence,
        canReadNotes: context.run.tools.includes('notebook.read'),
      }),
  });
}

type RecallInput = z.infer<typeof recallInputSchema>;

interface RecallCall {
  readonly call: ToolCall<RecallInput>;
  readonly thread: string;
  readonly callSequence: number;
  readonly canReadNotes: boolean;
}

async function runRecallCall(
  memory: RecallDependencies,
  options: RecallLineOptions,
  recall: RecallCall,
): Promise<ToolOutcome> {
  const input = recall.call.input;
  const refusal = pickRefusal(input);

  if (refusal !== null) {
    return { status: 'error', message: refusal };
  }

  if (input.topic !== undefined || input.topics === true) {
    return runTopicCall(memory, input);
  }

  const lines = {
    ownerName: options.ownerName,
    defaultZone: options.defaultZone,
    now: new Date(options.clock.now()),
  };

  const readRendered = makeItemReader(memory, lines, {
    readUsage: makeUsageReader(memory, recall.callSequence),
    readLinkedNotes: recall.canReadNotes ? options.readLinkedNotes : undefined,
    nowMs: options.clock.now(),
    defaultZone: options.defaultZone,
  });

  const searched = buildSearched(input);

  const itemIDs =
    input.itemIDs === undefined ? undefined : await readItemIDs(memory, input.itemIDs);

  const result = await memory.recall({
    ...buildRecallRequest(input, itemIDs, recall.thread),
    byteBudget: recallPageLimitBytes - measureEnvelope(input, searched),
    measureItem: async (item) => {
      const rendered = await readRendered(item);

      return Buffer.byteLength(JSON.stringify(rendered.json));
    },
  });

  const entries = await Promise.all(result.items.map((item) => readRendered(item)));

  const body = buildBody(result, entries, searched);
  const [first] = result.items;
  const isOversized = Buffer.byteLength(JSON.stringify(body)) > recallPageLimitBytes;

  const fitted =
    first === undefined || !isOversized
      ? { body, links: entries.map((entry) => entry.links) }
      : fitFirstItem(body, {
          item: first,
          links: entries[0]?.links ?? [],
          notes: entries[0]?.notes ?? [],
          lines,
          usage: entries[0]?.usage ?? '',
        });

  return {
    status: 'ok',
    result: fitted.body,
    record: {
      items: result.items.map((item, index) => toItemRecord(item, fitted.links[index] ?? [])),
      next: result.next,
      ...buildLeftOut(result.omitted),
    },
    ...buildHiddenUUIDs(collectRecallUUIDs(result, fitted.links)),
  };
}

function pickRefusal(input: RecallInput): string | null {
  const kinds = [input.query, input.itemIDs, input.topic, input.topics].filter(
    (kind) => kind !== undefined,
  );

  if (kinds.length > 1) {
    return 'refused: pass at most one of query, itemIDs, topic and topics in one call';
  }

  if (
    (input.topic !== undefined || input.topics !== undefined) &&
    (input.includeRetired !== undefined ||
      input.includeHistory !== undefined ||
      input.limit !== undefined)
  ) {
    return 'refused: topic and topics take none of includeRetired, includeHistory and limit';
  }

  if (input.after !== undefined && (input.query !== undefined || input.itemIDs !== undefined)) {
    return 'refused: after continues a list, a topic or topics, so pass it with neither query nor itemIDs';
  }

  return null;
}

interface RenderedItem {
  readonly notes: readonly LinkedNote[];
  readonly json: JSONObject;
  readonly links: readonly MomentLink[];
  readonly usage: string;
}

interface UsageSource {
  readonly readLinkedNotes: RecallLineOptions['readLinkedNotes'];
  readonly readUsage: () => Promise<MemoryUsage>;
  readonly nowMs: number;
  readonly defaultZone: string;
}

const noteLimit = 25;

// The rendering that the measure reads is the one the result returns, so a later clock reading
// cannot change a size after the store counted it.
function makeItemReader(
  memory: Pick<RecallDependencies, 'moments' | 'readSavedTimes'>,
  lines: MemoryLineOptions,
  usageSource: UsageSource,
): (item: RecalledItem) => Promise<RenderedItem> {
  const rendered = new Map<RecalledItem, Promise<RenderedItem>>();

  const readFresh = async (item: RecalledItem): Promise<RenderedItem> => {
    const links = await memory.moments.readLinks([item.itemID]);

    const itemLinks = links.get(item.itemID) ?? [];

    const [notes, usage, savedTimes] = await Promise.all([
      usageSource.readLinkedNotes?.(item.itemID, noteLimit + 1) ?? [],
      usageSource.readUsage(),
      memory.readSavedTimes([item.itemID]),
    ]);

    const report = buildUsageReport(usage, {
      itemID: item.itemID,
      savedAtMs: savedTimes.get(item.itemID),
    });

    const usageLine = formatUsageLine(report, usageSource);

    return {
      json: toItemJSON(item, lines, { links: itemLinks, usage: usageLine, notes }),
      notes,
      links: itemLinks,
      usage: usageLine,
    };
  };

  return (item) => {
    const cached = rendered.get(item);

    if (cached !== undefined) {
      return cached;
    }

    const pending = readFresh(item);

    rendered.set(item, pending);

    return pending;
  };
}

interface ItemExtras {
  readonly notes: readonly LinkedNote[];
  readonly notesCut?: boolean;
  readonly links: readonly MomentLink[];
  readonly usage: string;
}

function toItemJSON(item: RecalledItem, lines: MemoryLineOptions, extras: ItemExtras): JSONObject {
  const links = extras.links;

  return {
    ...toVersionJSON(item, lines, { next: null, number: { version: item.revision } }),
    gist: item.gist,
    topic: item.topic,
    triggers: [...item.triggers],
    itemID: item.shortID,
    usage: extras.usage,
    isPinned: item.isPinned,
    subject: item.subject,
    ...(item.search === undefined
      ? {}
      : {
          searchMode: item.search.mode,
          ...(item.search.fallback === undefined ? {} : { fallback: item.search.fallback }),
        }),
    ...(item.disputedBy === undefined ? {} : { disputedBy: item.disputedBy }),
    ...(item.supersededBy === undefined ? {} : { supersededBy: item.supersededBy }),
    ...(item.history === undefined
      ? {}
      : { history: item.history.map((version) => toPastVersionJSON(item, version, lines)) }),
    ...(item.labelHistory === undefined
      ? {}
      : {
          labelHistory: item.labelHistory.map((entry) => ({
            revision: entry.revision,
            gist: entry.gist,
            topic: entry.topic,
            triggers: [...entry.triggers],
          })),
        }),
    ...(extras.notes.length === 0
      ? {}
      : { notes: extras.notes.slice(0, noteLimit).map((note) => toLinkedNoteJSON(note)) }),
    ...(extras.notes.length > noteLimit || extras.notesCut === true ? { notesCut: true } : {}),
    ...(links.length === 0
      ? {}
      : { moments: links.map((link) => ({ momentID: link.momentID, title: link.title })) }),
  };
}

// An item shows its revision as `version`, and a history entry shows its text version as
// `textVersion`, so no recall field named `version` ever holds a text version.
type ShownNumber = { readonly version: number } | { readonly textVersion: number };

interface VersionLine {
  readonly next: NextVersion | null;
  readonly number: ShownNumber;
}

function toVersionJSON(
  version: RecalledVersion & { readonly shortID: string },
  lines: MemoryLineOptions,
  line: VersionLine,
): JSONObject {
  const shownVersion = 'version' in line.number ? line.number.version : version.version;

  return {
    ...line.number,
    change: version.isBridge ? 'kept' : version.change,
    state: version.state,
    text: version.text,
    about: renderMemoryLine({ ...version, shownVersion }, lines, line.next),
    ...(version.evidenceQuote === null ? {} : { quote: version.evidenceQuote }),
    ...(version.image === null
      ? {}
      : {
          image: { eventID: String(version.image.messageSequence), number: version.image.image },
        }),
    model: version.model,
  };
}

function toPastVersionJSON(
  item: RecalledItem,
  version: RecalledVersion,
  lines: MemoryLineOptions,
): JSONObject {
  const after = item.history?.find((later) => later.version === version.version + 1);

  const next =
    after === undefined
      ? null
      : { ref: `${item.shortID} v${after.version}`, isRetirement: after.change === 'retired' };

  return toVersionJSON({ ...version, shortID: item.shortID }, lines, {
    next,
    number: { textVersion: version.version },
  });
}

function toLinkedNoteJSON(note: LinkedNote): JSONObject {
  return { ...note };
}

// The usage counts only the records before this call, so a recall never counts itself.
function makeUsageReader(
  memory: Pick<RecallDependencies, 'readUsage'>,
  callSequence: number,
): () => Promise<MemoryUsage> {
  const state: { usage: Promise<MemoryUsage> | null } = { usage: null };

  return () => {
    state.usage ??= memory.readUsage(callSequence);

    return state.usage;
  };
}

const searchedQueryLength = 200;

// JSON escaping can grow a character to 6 bytes, so the echoed search is cut by its escaped size.
const searchedLimitBytes = 4000;

function buildSearched(input: RecallInput): JSONObject {
  const searched = {
    ...(input.query === undefined ? {} : { query: input.query.slice(0, searchedQueryLength) }),
    ...(input.itemIDs === undefined ? {} : { itemIDs: input.itemIDs }),
    ...(input.subjects === undefined ? {} : { subjects: input.subjects }),
  };

  if (searched.itemIDs === undefined) {
    return searched;
  }

  // Drop IDs from the end until the escaped echo fits, so the envelope never passes the page limit.
  let count = searched.itemIDs.length;

  while (
    count > 0 &&
    Buffer.byteLength(JSON.stringify({ ...searched, itemIDs: searched.itemIDs.slice(0, count) })) >
      searchedLimitBytes
  ) {
    count -= 1;
  }

  return { ...searched, itemIDs: searched.itemIDs.slice(0, count) };
}

function buildRecallRequest(
  input: RecallInput,
  itemIDs: readonly string[] | undefined,
  thread: string,
): RecallRequest {
  return {
    ...(input.query === undefined ? {} : { query: input.query }),
    ...(itemIDs === undefined ? {} : { itemIDs }),
    ...(input.includeRetired === undefined ? {} : { includeRetired: input.includeRetired }),
    ...(input.includeHistory === undefined ? {} : { includeHistory: input.includeHistory }),
    ...(input.after === undefined ? {} : { after: input.after }),
    ...(input.limit === undefined ? {} : { limit: input.limit }),
    ...(input.subjects === undefined ? {} : { subjects: input.subjects }),
    thread,
  };
}

const shortIDLength = 10;

// The bytes of the result without its items, with `leftOut` and `next` at the most they can take.
function measureEnvelope(input: RecallInput, searched: JSONObject): number {
  const isList = input.query === undefined && input.itemIDs === undefined;
  const limit = Math.min(input.limit ?? recallLimits.default, recallLimits.max);
  const namedCount = input.itemIDs?.length ?? limit;

  // `leftOut` lists short IDs only, so a long ID the model passed never reaches it.
  const unlistedIDs = isList
    ? []
    : Array.from({ length: namedCount }, () => 'x'.repeat(shortIDLength));

  return Buffer.byteLength(
    JSON.stringify({
      items: [],
      next: isList ? '9'.repeat(20) : null,
      searched,
      leftOut: { count: 999_999, itemIDs: unlistedIDs, versions: 999_999 },
    }),
  );
}

function buildBody(
  result: RecallResult,
  entries: readonly RenderedItem[],
  searched: JSONObject,
): JSONObject {
  const isEmpty = result.items.length === 0 && result.next === null;

  return {
    items: entries.map((entry) => entry.json),
    ...(isEmpty ? {} : { next: result.next }),
    searched,
    ...buildLeftOut(result.omitted),
  };
}

function buildLeftOut(omitted: RecallOmitted): JSONObject {
  if (omitted.count === 0 && omitted.versions === 0) {
    return {};
  }

  return {
    leftOut: {
      count: omitted.count,
      itemIDs: omitted.items.map((item) => item.shortID),
      versions: omitted.versions,
    },
  };
}

interface OversizedItem {
  readonly notes: readonly LinkedNote[];
  readonly item: RecalledItem;
  readonly links: readonly MomentLink[];
  readonly lines: MemoryLineOptions;
  readonly usage: string;
}

interface FittedResult {
  readonly body: JSONObject;
  readonly links: readonly (readonly MomentLink[])[];
}

// The record names each moment link by ID, so the links the result keeps are the links it records.
function fitFirstItem(body: JSONObject, oversized: OversizedItem): FittedResult {
  let links = oversized.links;
  let notes = oversized.notes.slice(0, noteLimit);
  let candidate = body;

  while (
    (links.length > 0 || notes.length > 0) &&
    Buffer.byteLength(JSON.stringify(candidate)) > recallPageLimitBytes
  ) {
    if (notes.length > 0) {
      notes = notes.slice(0, -1);
    } else {
      links = links.slice(0, -1);
    }

    candidate = {
      ...body,
      items: [
        toItemJSON(oversized.item, oversized.lines, {
          links,
          notes,
          notesCut: notes.length < oversized.notes.length,
          usage: oversized.usage,
        }),
      ],
    };
  }

  return { body: candidate, links: [links] };
}

// The record names each linked moment by ID only, so a destroy leaves no copy of its title here.
function toItemRecord(item: RecalledItem, links: readonly MomentLink[]): JSONObject {
  return {
    itemID: item.shortID,
    version: item.version,
    ...(links.length === 0 ? {} : { momentIDs: links.map((link) => link.momentID) }),
  };
}

function collectRecallUUIDs(
  result: RecallResult,
  links: readonly (readonly MomentLink[])[],
): (readonly [string, string])[] {
  return [
    ...result.items.map((item) => [item.shortID, item.itemID] as const),
    ...result.omitted.items.map((item) => [item.shortID, item.itemID] as const),
    ...links.flatMap((itemLinks) =>
      itemLinks.map((link) => [link.momentID, link.momentUUID] as const),
    ),
  ];
}
