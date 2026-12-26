import type { ImportRecord } from '@heynixie/events/import';
import {
  LINKED_KIND,
  MOMENT_TYPE,
  TOOL_USE_KEPT_KIND,
  TOOL_USE_TYPE,
  buildMomentClear,
  buildMomentItems,
} from '@heynixie/moments/import';
import type { MomentBody } from '@heynixie/moments/import';
import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportedVersion } from '@heynixie/versions/import';
import { MEMORY_TYPE } from './constants.ts';
import type { PlannedChange, PlannedMoment } from './types.ts';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // The imported history event that holds a v1 record.
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;

  // A short ID for a kept tool use, which v1 gave none.
  readonly newShortID: () => string;
}

// The events that v2 would have written, in the order v1 made the changes. Each version names the v1
// record it was copied from, so a forget of the moment erases that too.
export function buildMomentEvents(
  moments: readonly PlannedMoment[],
  identity: EventIdentity,
): ImportRecord[] {
  return moments
    .flatMap((moment) => [
      ...buildVersionRecords(moment, identity),
      ...buildToolUseRecords(moment, identity),
      ...buildLinkRecords(moment, identity),
    ])
    .toSorted((one, other) => one.order - other.order)
    .map((entry) => entry.record);
}

interface OrderedRecord {
  readonly order: number;
  readonly record: ImportRecord;
}

function buildVersionRecords(moment: PlannedMoment, identity: EventIdentity): OrderedRecord[] {
  const orders = new Map<string, number>();

  const stamp = (change: PlannedChange) => {
    const eventID = identity.newID();

    orders.set(eventID, change.sequence);

    return { eventID, atMs: change.atMs, actorID: pickActorID(change, identity) };
  };

  const [first, ...rest] = moment.versions.map((version): ImportedVersion<MomentBody> => ({
    ...stamp(version),
    content: { kind: 'present', body: version.body },
    ...buildMomentClear(version.body),
    references: [
      {
        role: 'copied-from',
        target: { type: 'event', id: identity.eventIDOf(version.sequence) },
      },
    ],
  }));

  if (first === undefined) {
    throw new Error(`the moments importer planned moment ${moment.momentID} with no version`);
  }

  const built = buildImportRecords(buildMomentItems(), {
    itemID: moment.momentID,
    shortID: moment.shortID,
    firstVersion: 1,
    versions: [first, ...rest],
    flags: [],
    retired: moment.retired === null ? null : stamp(moment.retired),
  });

  if (built.kind === 'invalid') {
    throw new Error(`the moments importer built a version that moments refuses: ${built.detail}`);
  }

  return built.records.map((record) => ({ order: orders.get(record.eventID) ?? 0, record }));
}

function pickActorID(change: PlannedChange, identity: EventIdentity): string {
  return change.isByUser ? identity.actors.ownerID : identity.actors.assistantID;
}

// v2 copies a tool use when the moment is kept, so each copy follows the first version.
function buildToolUseRecords(moment: PlannedMoment, identity: EventIdentity): OrderedRecord[] {
  const [kept] = moment.versions;

  return moment.toolUses.map((use) => ({
    order: kept.sequence,
    record: {
      eventID: identity.newID(),
      atMs: kept.atMs,
      actorID: pickActorID(kept, identity),
      kind: TOOL_USE_KEPT_KIND,
      subject: { type: TOOL_USE_TYPE, id: identity.newID() },
      shortID: identity.newShortID(),
      clear: {
        momentID: moment.momentID,
        seq: use.seq,
        position: use.position,
        atMs: use.atMs,
        actionID: null,
        name: use.name,
        outcome: use.outcome,
      },
      references: [{ role: 'copies', target: { type: MOMENT_TYPE, id: moment.momentID } }],
      content: { kind: 'present', payload: { input: use.input, result: use.result } },
    },
  }));
}

function buildLinkRecords(moment: PlannedMoment, identity: EventIdentity): OrderedRecord[] {
  return moment.links.map((link) => ({
    order: link.sequence,
    record: {
      eventID: identity.newID(),
      atMs: link.atMs,
      actorID: pickActorID(link, identity),
      kind: LINKED_KIND,
      subject: { type: MOMENT_TYPE, id: moment.momentID },
      clear: { itemType: MEMORY_TYPE, itemID: link.itemID },
      references: [{ role: 'copies', target: { type: MEMORY_TYPE, id: link.itemID } }],
      content: { kind: 'present', payload: {} },
    },
  }));
}
