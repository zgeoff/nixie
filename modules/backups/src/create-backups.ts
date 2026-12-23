import { defineFeature } from '@heynixie/kernel';
import type { HealthCheck, PartReport } from '@heynixie/kernel';
import {
  BACKUP_SET_SUBJECT_TYPE,
  DEFAULT_CHECK_EVERY_MS,
  DEFAULT_CHECK_RETRY_MS,
  LOOK_EVERY_MS,
} from './constants.ts';
import { buildReadBackups } from './operations/build-read-backups.ts';
import { buildStageBackup } from './operations/build-stage-backup.ts';
import { pickHealth } from './reads/pick-health.ts';
import { pickWaiting } from './reads/pick-waiting.ts';
import { runRound } from './round/run-round.ts';
import type { BackupsMemory } from './round/types.ts';
import { BACKUP_MIGRATIONS } from './schema/backup-migrations.ts';
import { backupProjection } from './state/backup-projection.ts';
import { readFirstFailedCheck } from './state/read-first-failed-check.ts';
import { readSet } from './state/read-set.ts';
import type { BackupsOptions, BackupsTables, WaitingRead } from './types.ts';

// Copies the store on a schedule and after each forget, into a folder that a separate job ships from.
// Off, it still answers that it is off, and does nothing after a forget either.
export function createBackups(options: BackupsOptions) {
  const staging = options.staging;
  const clock = options.clock;
  const everyMs = options.everyMs;
  const startedAtMs = clock.now();
  const memory: BackupsMemory = { isLookGood: false, lastReceivedAtMs: null, lastCheck: null };

  // Null with backups off, when nothing is ever seen.
  const seen = staging === null ? null : memory;

  const kit = defineFeature<BackupsTables>()({
    name: 'backups',
    subjects: { set: { shortIDPrefix: 'bak' } },
    migrations: BACKUP_MIGRATIONS,
  });

  const feature = kit.feature({
    operations: {
      'backups.stage': kit.operation(buildStageBackup(staging !== null)),
      'backups.read': kit.operation(buildReadBackups(seen)),
    },
    projections: [kit.projection(backupProjection)],
    workers:
      staging === null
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
                  ...options,
                  staging,
                  startedAtMs,
                  checkEveryMs: options.checkEveryMs ?? DEFAULT_CHECK_EVERY_MS,
                  checkRetryMs: options.checkRetryMs ?? DEFAULT_CHECK_RETRY_MS,
                  memory,
                }),
            },
          ],
  });

  const readHealth = (): PartReport =>
    seen === null
      ? { isReady: true, note: 'backups are off' }
      : pickHealth({ ...seen, nowMs: clock.now(), everyMs, startedAtMs });

  const check: HealthCheck = {
    part: 'backups',
    weight: 'dependency',
    check: () => Promise.resolve(readHealth()),
  };

  // What notifications read, to tell the user once of a backup that failed or is late.
  const waiting = {
    wakesOn: [BACKUP_SET_SUBJECT_TYPE],
    read: kit.readPort(async (tx): Promise<WaitingRead> => {
      if (staging === null) {
        return { items: [], nextAtMs: null };
      }

      const lastPublished = await readSet(tx, { states: ['published'], order: 'newest' });

      const above = lastPublished?.set ?? 0;

      return pickWaiting({
        nowMs: tx.nowMs,
        everyMs,
        startedAtMs,
        lastPublished,
        firstFailed: await readSet(tx, { states: ['failed'], order: 'oldest', above }),
        firstUnanswered: await readSet(tx, {
          states: ['staged', 'withdrawn'],
          order: 'oldest',
          above,
        }),
        firstFailedCheck: await readFirstFailedCheck(tx),
      });
    }),
  };

  return { feature, check, waiting };
}
