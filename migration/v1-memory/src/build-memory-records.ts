import type { ImportRecord } from '@heynixie/events/import';
import { buildMemoryImport } from '@heynixie/memory';
import type { MemoryImportItem, MemoryImportVersion } from '@heynixie/memory';
import invariant from 'tiny-invariant';
import type { Gone, ImportedItem, ImportedVersion, MemoryPlan, Refusal } from './types.ts';

type CitedSource = MemoryImportVersion['sources'][number];

export interface RecordIdentity {
  readonly actors: {
    readonly ownerID: string;
    readonly assistantID: string;
    readonly systemID: string;
  };

  // the subject a version cites for a v1 record, or null when the record has none to cite
  readonly citeOf: (sequence: number) => CitedSource | null;

  // when v1 erased the history of a forgotten record; null when the source kept no time
  readonly erasedAtOf: (sequence: number) => number | null;
  readonly newID: () => string;
}

export interface UncitedRecord {
  readonly itemID: string;
  readonly version: number;

  // the v1 record's sequence
  readonly sequence: number;
}

export interface MemoryRecords {
  readonly records: readonly ImportRecord[];
  readonly refusals: readonly Refusal[];

  // cites of v1 records that have no subject to cite, left out of the versions
  readonly uncited: readonly UncitedRecord[];
}

// The memory events a live install would have written, item by item in the order v1 made them.
// Each v1 version keeps its number; a version whose text is gone keeps its place with no content,
// and its event says whether v1 lost or discarded the key. Only the final pin and retirement arrive.
export function buildMemoryRecords(plan: MemoryPlan, identity: RecordIdentity): MemoryRecords {
  const records: ImportRecord[] = [];
  const refusals: Refusal[] = [];
  const uncited: UncitedRecord[] = [];

  for (const item of plan.items) {
    const built = { item: collectImportItem(item, identity), keyGone: new Map<string, Gone>() };

    uncited.push(...built.item.uncited);

    for (const [eventID, gone] of built.item.keyGone) {
      built.keyGone.set(eventID, gone);
    }

    const imported = buildMemoryImport(built.item.item);

    if (imported.kind === 'invalid') {
      refusals.push({
        code: 'memory-item-invalid',
        detail: `v1 memory item ${item.itemID} makes an event memory refuses (${imported.detail}); restore v1, check the item there, stop it and import again`,
      });
    } else {
      records.push(...imported.records.map((record) => markKeyGone(record, built.keyGone)));
    }
  }

  return { records, refusals, uncited };
}

interface CollectedItem {
  readonly item: MemoryImportItem;
  readonly uncited: readonly UncitedRecord[];

  // why each erased version's text is gone, by its event ID
  readonly keyGone: ReadonlyMap<string, Gone>;
}

function collectImportItem(item: ImportedItem, identity: RecordIdentity): CollectedItem {
  const [first, ...rest] = item.versions;

  invariant(first !== undefined, `the plan keeps a version of item ${item.itemID}`);

  const pickActorID = (isByOwner: boolean) =>
    isByOwner ? identity.actors.ownerID : identity.actors.assistantID;

  const uncited: UncitedRecord[] = [];

  const keyGone = new Map<string, Gone>();

  const toVersion = (version: ImportedVersion): MemoryImportVersion => {
    const sources = version.citedSequences.flatMap((sequence) => {
      const cited = identity.citeOf(sequence);

      if (cited === null) {
        uncited.push({ itemID: item.itemID, version: version.version, sequence });
      }

      return cited === null ? [] : [cited];
    });

    const eventID = identity.newID();

    if (version.content.kind === 'gone') {
      keyGone.set(eventID, version.content.gone);
    }

    return {
      eventID,
      atMs: version.atMs,
      actorID: identity.actors[`${version.madeBy}ID`],
      subject: version.subject,
      provenance: version.words.isOwn ? 'owner' : 'untrusted',
      untilMs: version.untilMs,
      sources,
      writer: {
        byOwner: version.words.isByOwner,
        threadID: null,
        model: version.words.model,
      },
      content: pickContent(version, identity),
    };
  };

  const versions: MemoryImportItem['versions'] = [
    toVersion(first),
    ...rest.map((version) => toVersion(version)),
  ];

  const retired = item.retired;

  return {
    uncited,
    keyGone,
    item: {
      itemID: item.itemID,
      shortID: item.shortID,
      firstVersion: first.version,
      versions,
      retired:
        retired === null
          ? null
          : {
              eventID: identity.newID(),
              atMs: retired.atMs,
              actorID: retired.isLapse ? identity.actors.systemID : pickActorID(retired.isByOwner),
            },
      pinned:
        item.pinned === null
          ? null
          : { eventID: identity.newID(), atMs: item.pinned.atMs, actorID: identity.actors.ownerID },
    },
  };
}

function pickContent(
  version: ImportedVersion,
  identity: RecordIdentity,
): MemoryImportVersion['content'] {
  const content = version.content;

  if (content.kind === 'gone') {
    return {
      kind: 'erased',
      erasedAtMs: content.gone === 'forgotten' ? identity.erasedAtOf(version.sequence) : null,
    };
  }

  // v1 can hold the words that the fact came from and those that asked for it.
  const quote = [...new Set(version.quotes.map((copy) => copy.quote))].join('\n');

  return {
    kind: 'present',
    text: content.text,
    gist: content.gist,
    topic: content.topic,
    triggers: content.triggers,
    ...(quote === '' ? {} : { quote }),
  };
}

// A version whose key v1 lost, discarded or purged carries why, as the history import marks a
// record, so verify and a later reader tell it apart from one the user forgot.
function markKeyGone(record: ImportRecord, keyGone: ReadonlyMap<string, Gone>): ImportRecord {
  const gone = keyGone.get(record.eventID);

  if (gone === undefined || gone === 'forgotten') {
    return record;
  }

  return { ...record, clear: { ...record.clear, v1: { keyGone: gone } } };
}
