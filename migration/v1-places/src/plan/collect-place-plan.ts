import type { JsonObject } from '@heynixie/events';
import type { PlaceAddedBy } from '@heynixie/places';
import type {
  Excluded,
  PlacePlan,
  PlannedPlace,
  Refusal,
  V1BlockRuleChange,
  V1PlaceRecord,
  V1PlaceRow,
  V1PlaceSource,
} from '../types.ts';
import { buildLeftOutPayload } from './build-left-out-payload.ts';
import { buildRuleChangePayload, isKnownReason } from './build-rule-change-payload.ts';
import { collectV1Blocks } from './collect-v1-blocks.ts';
import type { V1Block } from './collect-v1-blocks.ts';
import { resolveV1Entry } from './resolve-v1-entry.ts';
import type { V1Entry } from './resolve-v1-entry.ts';

interface ReadRow {
  readonly row: V1PlaceRow;
  readonly entry: V1Entry;
  readonly atMs: number;
}

// One place that comes in, with the oldest entry that names it.
interface HeldPlace {
  readonly first: ReadRow;
  readonly kind: PlannedPlace['kind'];
  readonly name: string | null;
}

const UNREADABLE =
  "a place in a form that nixie can't read, or a contact that is no address or number";

// Joins v1's directory with its two block rules. A place comes in when you marked it known or a rule
// blocks it, once however many entries name it, and blocked when a rule blocks any form of it.
export function collectPlacePlan(source: V1PlaceSource): PlacePlan {
  const records = new Map(source.records.map((record) => [record.sequence, record]));

  const refusals: Refusal[] = [];
  const read: ReadRow[] = [];

  for (const row of source.rows) {
    const atMs = records.get(row.addedSequence)?.atMs;

    if (atMs === undefined) {
      refusals.push({
        code: 'place-record-missing',
        detail: `v1's place ${row.shortID} has no record of who added it and when. Restore the v1 data from a backup taken by v1, and import again.`,
      });
    } else {
      read.push({ row, entry: resolveV1Entry(row, records), atMs });
    }
  }

  const blocked = collectV1Blocks(source.blockRules, collectShortIDs(read));

  const members = new Map<string, HeldPlace>();

  const reasons: string[] = [];

  for (const one of read.toSorted(
    (left, right) => left.row.addedSequence - right.row.addedSequence,
  )) {
    const place = one.entry.place;
    const reason = pickLeftOutReason(one, place !== null && blocked.blocks.has(place.text));

    if (reason !== null || place === null) {
      reasons.push(reason ?? UNREADABLE);
      continue;
    }

    const held = members.get(place.text);

    if (held !== undefined) {
      reasons.push('another entry of a place that comes in once');
    }

    members.set(place.text, {
      first: held?.first ?? one,
      kind: place.kind,
      name: held?.name ?? one.entry.name,
    });
  }

  const sequences = collectSequences(read, source.records);

  const listed = [...members].map(([text, held]): PlannedPlace => {
    const first = held.first;

    return {
      text,
      kind: held.kind,
      level: blocked.blocks.has(text) ? 'blocked' : 'known',
      name: held.name,
      addedBy: toAddedBy(first.row.addedBy),
      atMs: first.atMs,
      entry: { placeID: first.row.placeID, shortID: first.row.shortID },
      sequences: sequences.get(text) ?? [],
    };
  });

  const unlisted = [...blocked.blocks.values()]
    .filter((block) => !members.has(block.text))
    .map((block) => buildUnlisted(block, source.headAtMs, sequences.get(block.text) ?? []));

  const places = [...listed, ...unlisted].toSorted((left, right) => left.atMs - right.atMs);
  const leftOut = collectLeftOutPayloads(source.records, places);

  return {
    places,
    historyPayloads: new Map([
      ...leftOut,
      ...source.blockRuleChanges.map(
        (change) => [change.sequence, buildRuleChangePayload(change)] as const,
      ),
    ]),
    hasOldBlocks: source.blockRuleChanges.length > 0 || source.blockRules.length > 0,
    refusals: [...refusals, ...blocked.refusals],
    excluded: [
      ...collectExcluded(reasons, source.removalCount),
      ...collectLeftOutWords(leftOut.size),
      ...collectRuleChangeParts(source.blockRuleChanges),
    ],
  };
}

// The short ID of each entry in the directory, by its text in a rule.
function collectShortIDs(read: readonly ReadRow[]): ReadonlyMap<string, string> {
  const shortIDs = new Map<string, string>();

  for (const one of read) {
    if (!one.row.isRemoved && one.entry.pattern !== null) {
      shortIDs.set(one.entry.pattern.toLowerCase(), one.row.shortID);
    }
  }

  return shortIDs;
}

// Why a row stays out, or null for one that comes in. A block counts for more than your own mark, or
// than none.
function pickLeftOutReason(one: ReadRow, isBlocked: boolean): string | null {
  if (one.row.isRemoved) {
    return 'a place you removed; its records stay in imported history';
  }

  if (one.row.kind === 'handle') {
    return 'a chat handle, which no part of nixie can reach';
  }

  if (one.entry.pattern === null) {
    return 'a place whose words v1 no longer holds, because you forgot it or its key is gone';
  }

  if (one.entry.place === null) {
    return UNREADABLE;
  }

  if (isBlocked) {
    return null;
  }

  if (one.row.trust === 'self') {
    return 'one of your own places, which the feature that has it names';
  }

  return one.row.trust === 'blocked' ? 'a place that you neither marked known nor blocked' : null;
}

// The records of each place by its text. An entry left out holds a copy of the same words, so its
// records count too, and a forget of the place then reaches them.
function collectSequences(
  read: readonly ReadRow[],
  records: readonly V1PlaceRecord[],
): ReadonlyMap<string, readonly number[]> {
  const byPlaceID = Map.groupBy(records, (record) => record.placeID);
  const byText = Map.groupBy(read, (one) => one.entry.place?.text);

  const sequences = new Map<string, readonly number[]>();

  for (const [text, rows] of byText) {
    if (text !== undefined) {
      const own = new Set<number>();

      for (const one of rows) {
        own.add(one.row.addedSequence);

        for (const record of byPlaceID.get(one.row.placeID) ?? []) {
          own.add(record.sequence);
        }
      }

      sequences.set(
        text,
        [...own].toSorted((left, right) => left - right),
      );
    }
  }

  return sequences;
}

// v1's seed file held places you wrote yourself.
function toAddedBy(addedBy: V1PlaceRow['addedBy']): PlaceAddedBy {
  return addedBy === 'card' || addedBy === 'proposal' ? addedBy : 'you';
}

function buildUnlisted(
  block: V1Block,
  headAtMs: number,
  sequences: readonly number[],
): PlannedPlace {
  return {
    text: block.text,
    kind: block.kind,
    level: 'blocked',
    name: null,
    addedBy: 'you',
    atMs: block.atMs ?? headAtMs,
    entry: null,
    sequences,
  };
}

// The records that name no place that comes in, and so would keep words that nothing could forget.
function collectLeftOutPayloads(
  records: readonly V1PlaceRecord[],
  places: readonly PlannedPlace[],
): ReadonlyMap<number, JsonObject> {
  const tied = new Set(places.flatMap((place) => place.sequences));
  const payloads = new Map<number, JsonObject>();

  for (const record of records) {
    const payload = tied.has(record.sequence) ? null : buildLeftOutPayload(record);

    if (payload !== null) {
      payloads.set(record.sequence, payload);
    }
  }

  return payloads;
}

function collectExcluded(reasons: readonly string[], removalCount: number): readonly Excluded[] {
  const places = [...Map.groupBy(reasons, (reason) => reason)].map(([reason, rows]) => ({
    table: 'places',
    rows: rows.length,
    reason,
  }));

  return removalCount === 0
    ? places
    : [
        ...places,
        {
          table: 'place_removals',
          rows: removalCount,
          reason: 'the removal of a place, which stays out with it',
        },
      ];
}

function collectLeftOutWords(rows: number): readonly Excluded[] {
  return rows === 0
    ? []
    : [
        {
          table: 'records',
          rows,
          reason:
            "the words in an old record of a place that doesn't come in, because no forget could reach them; the record stays, and says what happened and when",
        },
      ];
}

// What the history loses of v1's changes to its block rules. Each record stays, so none of these
// rows is left out whole.
function collectRuleChangeParts(changes: readonly V1BlockRuleChange[]): readonly Excluded[] {
  return [
    {
      table: 'records',
      rows: changes.filter((change) => change.hasRule).length,
      reason:
        'the list in a change to a rule of blocked places, which places alone keeps, so that a forget reaches it; the record stays, and says who changed the rule and when',
    },
    {
      table: 'records',
      rows: changes.filter((change) => !isKnownReason(change.reason)).length,
      reason:
        'the reason in a change to a rule of blocked places, when it is not one of the two that v1 gives for a place added or removed; it could name a place',
    },
  ].filter((entry) => entry.rows > 0);
}
