import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import {
  CITES_ROLE,
  EVENT_TARGET_TYPE,
  ITEM_SUBJECT_TYPE,
  parseMemoryEvent,
} from '@heynixie/memory';
import type { ImportedItem, ImportedVersion, MemoryPlan } from './types.ts';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;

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
        kind: version.version === 1 ? 'memory.remembered' : 'memory.edited',
        subject,
        references: version.citedSequences.map((sequence): Reference => ({
          role: CITES_ROLE,
          target: { type: EVENT_TARGET_TYPE, id: identity.eventIDOf(sequence) },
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
                payload: buildContentPayload(item, version, identity.eventIDOf),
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

  const changes = item.changes.map((change) => ({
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

  const pins = item.pins.map((pin) => ({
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

function buildContentPayload(
  item: ImportedItem,
  version: ImportedVersion,
  eventIDOf: (sequence: number) => string,
): JsonObject {
  const content = version.content;

  if (content === null) {
    return {};
  }

  return {
    ...(version.version === 1
      ? { itemID: item.itemID, isPinned: false }
      : { version: version.version }),
    text: content.text,
    subject: version.subject,
    untilMs: version.untilMs,
    eventIDs: version.citedSequences.map((sequence) => eventIDOf(sequence)),
    gist: content.gist,
    topic: content.topic,
    triggers: [...content.triggers],
  };
}
