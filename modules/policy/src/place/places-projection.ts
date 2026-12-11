import { buildShortIDFromUUID } from '@heynixie/db/database';
import type { EnvelopeRecord, Projection } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { contactMarkedKnownCodec } from '../contact/contact-marked-known-codec';
import { contactUnmarkedCodec } from '../contact/contact-unmarked-codec';
import type { PolicyTables } from '../policy/policy-tables';
import { placesAddedCodec } from './places-added-codec';
import { placesChangedCodec } from './places-changed-codec';
import { placesRemovedCodec } from './places-removed-codec';
import { writePersonalRemovals } from './write-personal-removals';

// A rebuild must give the rows that the live log gave, and a fold cannot read erasable fields, so a
// contact keeps the kind `contact`, and place_removals holds each removal of an address, phone or
// handle.
export const placesProjection: Projection = {
  table: 'places',
  keyColumn: 'place_id',
  afterRebuild: writePersonalRemovals,
  fold: async (tx, record) => {
    const db = tx.$extendTables<PolicyTables>();

    if (record.kind === placesAddedCodec.kind) {
      return foldAdded(tx, record);
    }

    if (record.kind === placesChangedCodec.kind) {
      return foldChanged(tx, record);
    }

    if (record.kind === placesRemovedCodec.kind) {
      const placeID = placesRemovedCodec.decode(record.payload).placeID;

      if (placeID === undefined) {
        return [];
      }

      await db
        .updateTable('places')
        .set({ removed_sequence: record.sequence })
        .where('place_id', '=', placeID)
        .where('removed_sequence', 'is', null)
        .execute();

      return [placeID];
    }

    if (record.kind === contactMarkedKnownCodec.kind) {
      return foldContactMarked(tx, record);
    }

    if (record.kind === contactUnmarkedCodec.kind) {
      const unmarked = contactUnmarkedCodec.decode(record.payload);

      await db
        .updateTable('places')
        .set({ removed_sequence: record.sequence })
        .where('place_id', '=', unmarked.contactID)
        .where('origin', '=', 'contact')
        .where('removed_sequence', 'is', null)
        .execute();

      return [unmarked.contactID];
    }

    return [];
  },
};

async function foldAdded(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<PolicyTables>();
  const added = placesAddedCodec.decode(record.payload);

  await db
    .insertInto('places')
    .values({
      place_id: added.placeID,
      short_id: added.shortID,
      origin: 'added',
      kind: added.kind,
      trust: toStoredTrust(added) ?? 'known',
      added_by: added.addedBy,
      name: added.name ?? null,
      domain: added.domain ?? null,
      subdomains: added.subdomains === undefined ? null : Number(added.subdomains),
      added_sequence: record.sequence,
      removed_sequence: null,
      name_sequence: null,
      last_used_at: null,
    })
    .execute();

  return [added.placeID];
}

// The column holds an older release's level, and a mark after it: known, self, or blocked for an
// entry with no mark. An entry at read or act reads as marked known, and the upgrade has written
// its place rule. A record that holds a mark sets the mark.
interface PlaceRecordFields {
  readonly trust?: string | undefined;
  readonly mark?: 'known' | 'self' | 'none' | undefined;
}

function toStoredTrust(fields: PlaceRecordFields): string | undefined {
  if (fields.mark === undefined) {
    return fields.trust;
  }

  return fields.mark === 'none' ? 'blocked' : fields.mark;
}

async function foldChanged(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<PolicyTables>();
  const changed = placesChangedCodec.decode(record.payload);

  await db
    .updateTable('places')
    .set({
      name_sequence: record.sequence,
      ...(toStoredTrust(changed) === undefined ? {} : { trust: toStoredTrust(changed) }),
      ...(changed.name === undefined ? {} : { name: changed.name }),
    })
    .where('place_id', '=', changed.placeID)
    .execute();

  return [changed.placeID];
}

async function foldContactMarked(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const db = tx.$extendTables<PolicyTables>();
  const marked = contactMarkedKnownCodec.decode(record.payload);

  await db
    .insertInto('places')
    .values({
      place_id: marked.contactID,
      short_id: buildShortIDFromUUID(marked.contactID),
      origin: 'contact',
      kind: 'contact',
      trust: 'known',
      added_by: 'you',
      name: null,
      domain: null,
      subdomains: null,
      added_sequence: record.sequence,
      removed_sequence: null,
      name_sequence: null,
      last_used_at: null,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  return [marked.contactID];
}
