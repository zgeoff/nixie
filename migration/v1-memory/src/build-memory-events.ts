import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import {
  CITES_ROLE,
  EVENT_TARGET_TYPE,
  ITEM_SUBJECT_TYPE,
  parseMemoryEvent,
} from '@heynixie/memory';
import invariant from 'tiny-invariant';
import type { ImportedItem, ImportedVersion, MemoryPlan } from './types.ts';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;

  // the event a version cites for a v1 record: the imported message's own event, which memory can
  // read and a forget of the message erases, or the history event of any other record
  readonly citedEventIDOf: (sequence: number) => string;

  // when the history event of a forgotten v1 record was erased; null when the source kept no time
  readonly erasedAtOf: (sequence: number) => number | null;
  readonly newID: () => string;
}

// The memory events a live install would have written, dated and ordered as v1 recorded them. A
// forgotten item's content events arrive erased, which leaves the same forgotten row as a forget.
export function buildMemoryEvents(plan: MemoryPlan, identity: EventIdentity): ImportRecord[] {
  const built = plan.items
    .flatMap((item) => buildItemRecords(item, identity))
    .toSorted((left, right) => left.sequence - right.sequence || left.step - right.step);

  for (const entry of built) {
    if (entry.record.content.kind === 'present') {
      const parsed = parseMemoryEvent(entry.record.kind, entry.record.content.payload);

      if (parsed.kind === 'invalid') {
        throw new Error(`the memory importer built an event memory refuses: ${parsed.issue}`);
      }
    }
  }

  return built.map((entry) => entry.record);
}

interface OrderedRecord {
  readonly sequence: number;

  // the order of the events one v1 record becomes
  readonly step: number;
  readonly record: ImportRecord;
}

// The conversation message an imported v1 record became shares the record's history event ID, so a
// quote copies that message and forgetting the message erases the quote.
const MESSAGE_SUBJECT_TYPE = 'conversation.message';

function buildItemRecords(item: ImportedItem, identity: EventIdentity): OrderedRecord[] {
  const subject = { type: ITEM_SUBJECT_TYPE, id: item.itemID };
  const start = collectItemStart(item);

  const pickActorID = (isByOwner: boolean) =>
    isByOwner ? identity.actors.ownerID : identity.actors.assistantID;

  const versions = item.versions.flatMap((version): OrderedRecord[] => [
    {
      sequence: version.sequence,
      step: 0,
      record: {
        eventID: identity.newID(),
        atMs: version.atMs,
        actorID: pickActorID(version.isByOwner),
        kind: version === start.first ? 'memory.remembered' : 'memory.edited',
        subject,
        references: version.citedSequences.map((sequence): Reference => ({
          role: CITES_ROLE,
          target: { type: EVENT_TARGET_TYPE, id: identity.citedEventIDOf(sequence) },
        })),
        open: {
          version: version.version,
          shortID: item.shortID,
          provenance: version.isByOwner ? 'owner' : 'untrusted',
        },
        content:
          version.content === null
            ? { kind: 'erased', erasedAtMs: identity.erasedAtOf(version.sequence) }
            : {
                kind: 'present',
                payload: buildContentPayload(item, version, start, identity.citedEventIDOf),
              },
      },
    },
    ...version.quotes.map((quote, index) => ({
      sequence: version.sequence,
      step: 1 + index,
      record: {
        eventID: identity.newID(),
        atMs: version.atMs,
        actorID: pickActorID(version.isByOwner),
        kind: 'memory.quoted',
        subject,
        references: [
          {
            role: 'copies',
            target: { type: MESSAGE_SUBJECT_TYPE, id: identity.eventIDOf(quote.sequence) },
          },
        ],
        content: { kind: 'present' as const, payload: { quote: quote.quote } },
      },
    })),
  ]);

  const changes = start.changes.map((change) => ({
    sequence: change.sequence,
    step: 10,
    record: {
      eventID: identity.newID(),
      atMs: change.atMs,
      actorID: pickActorID(change.isByOwner),
      kind: change.kind === 'retired' ? 'memory.retired' : 'memory.restored',
      subject,
      content: {
        kind: 'present' as const,
        payload: change.kind === 'retired' ? { isLapse: change.isLapse } : {},
      },
    },
  }));

  const pins = start.pins.map((pin) => ({
    sequence: pin.sequence,
    step: 0,
    record: {
      eventID: identity.newID(),
      atMs: pin.atMs,
      actorID: identity.actors.ownerID,
      kind: 'memory.pinned',
      subject,
      content: { kind: 'present' as const, payload: { isPinned: pin.isPinned } },
    },
  }));

  return [...versions, ...changes, ...pins];
}

interface ItemStart {
  readonly first: ImportedVersion;
  readonly isPinned: boolean;
  readonly changes: ImportedItem['changes'];
  readonly pins: ImportedItem['pins'];
}

interface Sequenced {
  readonly sequence: number;
}

// The first event of an item is its first kept version, which a purge in v1 may have left past 1.
// A pin or a retire recorded on the removed versions before it folds into that first event.
function collectItemStart(item: ImportedItem): ItemStart {
  const [first] = item.versions;

  invariant(first !== undefined, 'the plan keeps at least one version of each item');

  const isEarlier = (entry: Sequenced) => entry.sequence < first.sequence;
  const earlierChange = item.changes.findLast((change) => isEarlier(change));

  const foldedRetire =
    earlierChange?.kind === 'retired'
      ? [{ ...earlierChange, sequence: first.sequence, atMs: first.atMs }]
      : [];

  return {
    first,
    isPinned: item.pins.findLast((pin) => isEarlier(pin))?.isPinned ?? false,
    changes: [...foldedRetire, ...item.changes.filter((change) => !isEarlier(change))],
    pins: item.pins.filter((pin) => !isEarlier(pin)),
  };
}

function buildContentPayload(
  item: ImportedItem,
  version: ImportedVersion,
  start: ItemStart,
  citedEventIDOf: (sequence: number) => string,
): JsonObject {
  const content = version.content;

  if (content === null) {
    return {};
  }

  return {
    ...(version === start.first
      ? {
          itemID: item.itemID,
          isPinned: start.isPinned,
          ...(version.version === 1 ? {} : { version: version.version }),
        }
      : { version: version.version }),
    text: content.text,
    subject: version.subject,
    untilMs: version.untilMs,
    eventIDs: version.citedSequences.map((sequence) => citedEventIDOf(sequence)),
    gist: content.gist,
    topic: content.topic,
    triggers: [...content.triggers],
  };
}
