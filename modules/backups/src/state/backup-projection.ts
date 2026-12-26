import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { BACKUP_SET_SUBJECT_TYPE } from '../constants.ts';
import type { BackupEvent, BackupsTables } from '../types.ts';
import { parseBackupEvent } from './parse-backup-event.ts';

const KINDS = [
  'backups.asked',
  'backups.staged',
  'backups.received',
  'backups.withdrawn',
  'backups.checked',
] as const satisfies readonly BackupEvent['kind'][];

// Reads only the event and backups_sets, never the clock, so a rebuild gives the same rows.
export const backupProjection: Projection<BackupsTables> = {
  name: 'sets',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('backups_sets').execute();
  },
  apply: (db, event) => applyBackupEvent(db, event),
  forget: async (db, event) => {
    if (event.subject.type === BACKUP_SET_SUBJECT_TYPE) {
      await db.deleteFrom('backups_sets').where('set_id', '=', event.subject.id).execute();
    }
  },
};

type ProjectedEvent = Parameters<Projection<BackupsTables>['apply']>[1];

async function applyBackupEvent(
  db: Transaction<BackupsTables>,
  event: ProjectedEvent,
): Promise<void> {
  const setID = event.subject.id;
  const updateSet = () => db.updateTable('backups_sets').where('set_id', '=', setID);

  await match(parseBackupEvent(event.kind, event.data))
    .with({ kind: 'backups.asked' }, async () => {
      await db.insertInto('backups_sets').values({ set_id: setID, state: 'asked' }).execute();
    })
    .with({ kind: 'backups.staged' }, async (parsed) => {
      const staged = {
        state: 'staged',
        set_number: parsed.payload.set,
        log_seq: parsed.payload.logSeq,
        staged_at_ms: event.atMs,
      } as const;

      // A set that the user asked for has its row already.
      await db
        .insertInto('backups_sets')
        .values({ set_id: setID, ...staged })
        .onConflict((conflict) => conflict.column('set_id').doUpdateSet(staged))
        .execute();
    })
    .with({ kind: 'backups.received' }, async (parsed) => {
      await updateSet()
        .set({
          state: parsed.payload.outcome,
          received_at_ms: event.atMs,
          received_event_id: event.eventID,
        })
        .execute();
    })
    .with({ kind: 'backups.withdrawn' }, async () => {
      await updateSet().set({ state: 'withdrawn' }).execute();
    })
    .with({ kind: 'backups.checked' }, async (parsed) => {
      await updateSet()
        .set({
          check_outcome: parsed.payload.outcome,
          checked_at_ms: event.atMs,
          checked_seq: event.seq,
        })
        .execute();
    })
    .exhaustive();
}
