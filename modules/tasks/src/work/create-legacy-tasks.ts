import { defineFeature } from '@heynixie/kernel';
import type { WiredTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import type { TasksTables } from '../types.ts';
import { createTaskRecovery } from './cleanup/create-task-recovery.ts';
import { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import { WORK_MIGRATIONS } from './schema/work-migrations.ts';
import { WORK_PROJECTION } from './state/work-projection.ts';
import { createHistoryPositions } from './upgrade/create-history-positions.ts';
import { readImportedWords } from './upgrade/read-imported-words.ts';
import { readLegacyTaskRecords } from './upgrade/read-legacy-task-records.ts';
import { writeConvertedHistory } from './upgrade/write-converted-history.ts';

// Keep the old feature name so the event owners and released migration identities still match.
export function createLegacyTasks(
  eraseTranscript: (wired: WiredTx, inboxID: string) => Promise<unknown>,
  isConverting: boolean,
) {
  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk', forget: 'never' },
      run: { shortIDPrefix: 'trn', forget: 'never' },
      settings: { shortIDPrefix: 'tse', forget: 'plain' },
    },
    migrations: WORK_MIGRATIONS,
  });

  const recovery = createTaskRecovery();
  const positions = createHistoryPositions();

  const feature = kit.feature({
    about: 'Retained records from before agents worked in ordinary threads.',
    operations: {},
    projections: [kit.projection(WORK_PROJECTION), kit.projection(tasksSettings.projection)],
    inMemory: isConverting ? [recovery.projection, positions.projection] : [],
  });

  return {
    feature,
    historyMessageTypes: new Map(
      Object.entries(TASK_MESSAGE_TYPES).map(([name, type]) => [`tasks.${name}`, type] as const),
    ),
    readImportedWords: kit.readPort(readImportedWords),
    eraseUpgradeTranscripts: kit.port(async (tx, inboxIDs: ReadonlySet<string>) => {
      for (const inboxID of inboxIDs) {
        await eraseTranscript(tx.wired, inboxID);
      }
    }),
    importUpgradeHistory: (
      wired: Parameters<typeof writeConvertedHistory>[0],
      input: Parameters<typeof writeConvertedHistory>[1],
      writeHistory: Parameters<typeof writeConvertedHistory>[2]['writeHistory'],
    ) => writeConvertedHistory(wired, input, { writeHistory, pickPosition: positions.pick }),

    readUpgradeSource: kit.readPort(async (tx) => {
      const isWhole = await tx.readIsWhole([WORK_PROJECTION.name]);

      invariant(isWhole, 'repair task records before converting them');

      return {
        ...(await readLegacyTaskRecords(tx)),
        recoveredErasure: await recovery.readErasedInboxes(tx),
        wakeLimit: await readWakeLimit(tx),
      };
    }),
  };
}
