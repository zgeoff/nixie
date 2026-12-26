import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { ENTRY_KINDS, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { VaultTables } from '../types.ts';
import { parseVaultEvent } from './parse-vault-event.ts';

export const ENTRIES_PROJECTION: Projection<VaultTables> = {
  name: 'entries',
  version: 1,
  kinds: Object.values(ENTRY_KINDS),
  reset: async (db) => {
    await db.deleteFrom('vault_entries').execute();
    await db.deleteFrom('vault_entry_sites').execute();
  },
  apply: async (db, event) => {
    if (event.kind === ENTRY_KINDS.added) {
      await writeAdded(db, event);
    } else if (event.kind === ENTRY_KINDS.changed) {
      await writeChanged(db, event);
    } else {
      await db
        .updateTable('vault_entries')
        .set({ overdue_at_ms: event.atMs })
        .where('entry_id', '=', event.subject.id)
        .execute();
    }
  },
  forget: async (db, event) => {
    if (event.subject.type === ENTRY_SUBJECT_TYPE && event.isClearLost !== true) {
      await writeForgotten(db, event);
    }
  },
};

type VaultDb = Transaction<VaultTables>;

type StoredEvent = Parameters<Projection<VaultTables>['apply']>[1];

async function writeAdded(db: VaultDb, event: StoredEvent): Promise<void> {
  const added = parseVaultEvent.entryAdded(event.clear);
  const words = parseVaultEvent.entryWords(event.data);

  await db
    .insertInto('vault_entries')
    .values({
      entry_id: event.subject.id,
      short_id: event.shortID,
      added_event_id: event.eventID,
      kind: added.kind,
      group_id: added.groupID,
      is_assistant_owned: Number(added.isAssistantOwned),
      is_pending: Number(added.isPending),
      is_forgotten: 0,
      version: 1,
      refs: '[]',
      next_ref: null,
      overdue_at_ms: null,
      seq: event.seq,
    })
    .execute();

  await writeSites(db, event.subject.id, words.sites);
}

async function writeSites(db: VaultDb, entryID: string, sites: readonly string[]): Promise<void> {
  await db.deleteFrom('vault_entry_sites').where('entry_id', '=', entryID).execute();

  if (sites.length > 0) {
    await db
      .insertInto('vault_entry_sites')
      .values(sites.map((site, place) => ({ entry_id: entryID, place, site })))
      .execute();
  }
}

async function writeChanged(db: VaultDb, event: StoredEvent): Promise<void> {
  const changed = parseVaultEvent.entryChanged(event.clear);
  const sites = parseVaultEvent.changedSites(event.data);

  await db
    .updateTable('vault_entries')
    .set({
      group_id: changed.groupID,
      is_pending: Number(changed.isPending),
      version: changed.version,
      refs: JSON.stringify(changed.refs),
      next_ref: changed.nextRef,
      seq: event.seq,
    })
    .where('entry_id', '=', event.subject.id)
    .execute();

  if (sites !== null) {
    await writeSites(db, event.subject.id, sites);
  }
}

const NOTHING_LEFT = {
  is_pending: 0,
  is_forgotten: 1,
  refs: '[]',
  next_ref: null,
  overdue_at_ms: null,
};

// A forgotten entry stays as a row with its ID, its group and no word. A rebuild meets each erased
// event here for the first time, and the live store for the second, so a write keeps to the order of
// the log.
async function writeForgotten(db: VaultDb, event: EventEnvelope): Promise<void> {
  const entryID = event.subject.id;

  await db.deleteFrom('vault_entry_sites').where('entry_id', '=', entryID).execute();

  if (event.kind === ENTRY_KINDS.added) {
    const added = parseVaultEvent.entryAdded(event.clear);

    await db
      .insertInto('vault_entries')
      .values({
        ...NOTHING_LEFT,
        entry_id: entryID,
        short_id: event.shortID,
        added_event_id: event.eventID,
        kind: added.kind,
        group_id: added.groupID,
        is_assistant_owned: Number(added.isAssistantOwned),
        version: 1,
        seq: event.seq,
      })
      .onConflict((conflict) => conflict.column('entry_id').doUpdateSet(NOTHING_LEFT))
      .execute();
  } else if (event.kind === ENTRY_KINDS.changed) {
    const changed = parseVaultEvent.entryChanged(event.clear);

    await db
      .updateTable('vault_entries')
      .set({
        ...NOTHING_LEFT,
        group_id: changed.groupID,
        version: changed.version,
        seq: event.seq,
      })
      .where('entry_id', '=', entryID)
      .where('seq', '<=', event.seq)
      .execute();
  }
}
