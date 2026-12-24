import { defineFeature } from '@heynixie/kernel';
import type { HealthCheck, PartReport } from '@heynixie/kernel';
import { BACKUP_SET_SUBJECT_TYPE, LOOK_EVERY_MS } from './constants.ts';
import { buildReadBackups } from './operations/build-read-backups.ts';
import { buildStageBackup } from './operations/build-stage-backup.ts';
import { pickHealth } from './reads/pick-health.ts';
import type { Notice } from './reads/pick-notice.ts';
import { readNotice } from './reads/read-notice.ts';
import { runRound } from './round/run-round.ts';
import type { BackupsMemory } from './round/types.ts';
import { BACKUP_MIGRATIONS } from './schema/backup-migrations.ts';
import { backupProjection } from './state/backup-projection.ts';
import type { BackupsOptions, BackupsTables, WaitingItem, WaitingRead } from './types.ts';

// Copies the store on a schedule and after each forget, into a folder that a separate job ships from.
// Off, it still answers that it is off, and does nothing after a forget either.
export function createBackups(options: BackupsOptions) {
  const source = options.source;
  const clock = options.clock;

  const memory: BackupsMemory = {
    startedAtMs: null,
    isLookGood: false,
    lastReceivedAtMs: null,
    lastCheck: null,
  };

  // The first use, which is as nixie starts: the worker, the health and the waiting items all ask then.
  const readStartedAtMs = (): number => {
    memory.startedAtMs ??= clock.now();

    return memory.startedAtMs;
  };

  // Null with backups off, when nothing is ever seen.
  const seen =
    source === null
      ? null
      : {
          readIsLookGood: () => memory.isLookGood,
          readNoticeOptions: () => ({
            everyMs: source.everyMs,
            startedAtMs: readStartedAtMs(),
          }),
        };

  const kit = defineFeature<BackupsTables>()({
    name: 'backups',
    subjects: { set: { shortIDPrefix: 'bak' } },
    migrations: BACKUP_MIGRATIONS,
  });

  const feature = kit.feature({
    about: 'take a backup now, and read how the backups are.',
    operations: {
      'backups.stage': kit.operation(buildStageBackup(source !== null)),
      'backups.read': kit.operation(buildReadBackups(seen)),
    },
    projections: [kit.projection(backupProjection)],
    workers:
      source === null
        ? []
        : [
            {
              name: 'stage',
              everyMs: LOOK_EVERY_MS,
              wakesOn: { forgets: true, kinds: ['backups.asked'] },

              // A pause must not make a forget wait to leave the backups.
              runsWhileHeld: true,
              work: (context) =>
                runRound(context, {
                  ...source,
                  listKeptFiles: options.listKeptFiles,
                  startedAtMs: readStartedAtMs(),
                  memory,
                }),
            },
          ],
  });

  const readHealth = (): PartReport =>
    source === null
      ? { isReady: true, note: 'backups are off' }
      : pickHealth({
          ...memory,
          nowMs: clock.now(),
          everyMs: source.everyMs,
          startedAtMs: readStartedAtMs(),
        });

  const check: HealthCheck = {
    part: 'backups',
    weight: 'dependency',
    check: () => Promise.resolve(readHealth()),
  };

  // What notifications read, to tell the user once of a backup that failed or is late.
  const waiting = {
    wakesOn: [BACKUP_SET_SUBJECT_TYPE],
    read: kit.readPort(async (tx): Promise<WaitingRead> => {
      if (seen === null) {
        return { items: [], nextAtMs: null };
      }

      const picked = await readNotice(tx, seen.readNoticeOptions());

      return {
        items: picked.notice === null ? [] : [buildWaitingItem(picked.notice)],
        nextAtMs: picked.nextAtMs,
      };
    }),
  };

  return { feature, check, waiting };
}

function buildWaitingItem(notice: Notice): WaitingItem {
  return {
    subject: { type: BACKUP_SET_SUBJECT_TYPE, id: notice.setID ?? 'none-staged' },
    sinceMs: notice.sinceMs,
    level: 'alert',
  };
}
