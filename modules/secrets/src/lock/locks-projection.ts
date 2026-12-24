import type { Migration, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ServiceTables } from '../service/sites-projection.ts';
import { LOCK_KINDS } from './constants.ts';
import { parseLockClear } from './parse-lock-clear.ts';

interface SealedPart {
  readonly event_id: string;
  readonly subject_id: string;
}

// Each row names the event that seals its part, and goes when that event is forgotten.
export interface LocksTables {
  // at most one row
  readonly secrets_lock_pair: SealedPart & { public_key_digest: string };
  readonly secrets_recovery_copy: SealedPart & { version: number };
  readonly secrets_lock_copies: SealedPart & { passkey_id: string };
  readonly secrets_locks: SealedPart & { lock_id: string };
}

const TABLES = {
  secrets_lock_pair: ['public_key_digest', 'text'],
  secrets_recovery_copy: ['version', 'integer'],
  secrets_lock_copies: ['passkey_id', 'text'],
  secrets_locks: ['lock_id', 'text'],
} as const;

const TABLE_NAMES = [
  'secrets_lock_pair',
  'secrets_recovery_copy',
  'secrets_lock_copies',
  'secrets_locks',
] as const;

export const LOCKS_MIGRATION: Migration = {
  name: 'create-locks',
  up: async (db) => {
    for (const name of TABLE_NAMES) {
      const [column, type] = TABLES[name];

      await db.schema
        .createTable(name)
        .addColumn(column, type, (made) => made.primaryKey())
        .addColumn('event_id', 'text', (made) => made.notNull())
        .addColumn('subject_id', 'text', (made) => made.notNull())
        .execute();
    }
  },
};

export const LOCKS_PROJECTION: Projection<ServiceTables> = {
  name: 'locks',
  version: 1,
  kinds: Object.values(LOCK_KINDS),
  reset: async (db) => {
    for (const name of TABLE_NAMES) {
      await db.deleteFrom(name).execute();
    }
  },
  apply: async (db, event) => {
    const part = { event_id: event.eventID, subject_id: event.subject.id };

    await match(parseLockClear(event.kind, event.clear))
      .with({ kind: LOCK_KINDS.setUp }, (setUp) =>
        db
          .insertInto('secrets_lock_pair')
          .values({ ...part, public_key_digest: setUp.publicKeyDigest })
          .execute(),
      )
      .with({ kind: LOCK_KINDS.recoveryCopySet }, (set) =>
        db
          .insertInto('secrets_recovery_copy')
          .values({ ...part, version: set.version })
          .execute(),
      )
      .with({ kind: LOCK_KINDS.copyAdded }, (added) =>
        db
          .insertInto('secrets_lock_copies')
          .values({ ...part, passkey_id: added.passkeyID })
          .onConflict((conflict) => conflict.column('passkey_id').doUpdateSet(part))
          .execute(),
      )
      .with({ kind: LOCK_KINDS.made }, (made) =>
        db
          .insertInto('secrets_locks')
          .values({ ...part, lock_id: made.lockID })
          .execute(),
      )
      .exhaustive();
  },
  forget: async (db, event) => {
    for (const name of TABLE_NAMES) {
      await db.deleteFrom(name).where('event_id', '=', event.eventID).execute();
    }
  },
};
