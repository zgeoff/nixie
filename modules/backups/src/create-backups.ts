import { defineFeature } from '@heynixie/kernel';
import type { HealthCheck, Log, PartReport } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { BACKUP_SET_SUBJECT_TYPE, LOOK_EVERY_MS } from './constants.ts';
import { buildReadBackups } from './operations/build-read-backups.ts';
import { buildStageBackup } from './operations/build-stage-backup.ts';
import { pickHealth } from './reads/pick-health.ts';
import { pickWaiting } from './reads/pick-waiting.ts';
import { logReceived } from './round/log-received.ts';
import { runRound } from './round/run-round.ts';
import type { BackupsMemory } from './round/types.ts';
import { writeReceived } from './round/write-received.ts';
import { BACKUP_MIGRATIONS } from './schema/backup-migrations.ts';
import { backupProjection } from './state/backup-projection.ts';
import { readFirstFailedCheck } from './state/read-first-failed-check.ts';
import { readRecordedSets } from './state/read-recorded-sets.ts';
import { readSet } from './state/read-set.ts';
import type { BackupsHost, BackupsOptions, BackupsTables, WaitingRead } from './types.ts';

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
    zone: null,
  };

  // The first use, which is as nixie starts: the worker, the health and the waiting items all ask then.
  const readStartedAtMs = (): number => {
    memory.startedAtMs ??= clock.now();

    return memory.startedAtMs;
  };

  // Null with backups off, when nothing is ever seen.
  const seen = source === null ? null : { memory, everyMs: source.everyMs };

  const kit = defineFeature<BackupsTables>()({
    name: 'backups',
    subjects: { set: { shortIDPrefix: 'bak', forget: 'plain' } },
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
                  readZone: options.readZone,
                  startedAtMs: readStartedAtMs(),
                  memory,
                }),
            },
          ],
  });

  const readHealth = (): PartReport =>
    source === null
      ? { isReady: true, note: 'Off: this nixie keeps no backups.' }
      : pickHealth({
          ...memory,
          nowMs: clock.now(),
          everyMs: source.everyMs,
          startedAtMs: readStartedAtMs(),
        });

  const check: HealthCheck & { readonly hasLooked: () => boolean } = {
    part: 'backups',
    weight: 'dependency',
    check: () => Promise.resolve(readHealth()),

    // The worker reads the zone in its first whole look, with the last backup.
    hasLooked: () => source === null || memory.zone !== null,
  };

  // What notifications read, to tell the user once of a backup that failed or is late.
  const waiting = {
    wakesOn: [BACKUP_SET_SUBJECT_TYPE],
    read: kit.readPort(async (tx): Promise<WaitingRead> => {
      if (source === null) {
        return { items: [], nextAtMs: null };
      }

      const lastPublished = await readSet(tx, { states: ['published'], order: 'newest' });

      const above = lastPublished?.set ?? 0;

      return pickWaiting({
        nowMs: tx.nowMs,
        everyMs: source.everyMs,
        startedAtMs: readStartedAtMs(),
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

  const readWaitingSets = kit.readPort((tx) => readRecordedSets(tx, []));
  const receive = kit.port(writeReceived);

  // Records what the job answered for each set that waits. The host calls it before it asks for a
  // backup, because a set that the job sent a moment ago still counts as waiting until then.
  const recordReceipts = async (host: BackupsHost, log: Log): Promise<void> => {
    const waitingSets = source === null ? [] : await host.readPorts(readWaitingSets);

    if (source === null || waitingSets.length === 0) {
      return;
    }

    // The worker reads the same folder and reports why it can't, so here the ask goes on without it.
    const found = await toSettledResult(source.staging.listSets());

    if (found.status === 'rejected') {
      return;
    }

    for (const staged of found.value) {
      const receipt = staged.receipt;

      if (receipt !== null) {
        const answered = { set: staged.set, receipt };

        const received = await host.writePorts((wired) => receive(wired, answered));

        if (received !== null) {
          logReceived(log, staged.set, received);
        }
      }
    }
  };

  return { feature, check, waiting, recordReceipts };
}
