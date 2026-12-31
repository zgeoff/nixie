import { defineFeature } from '@heynixie/kernel';
import type { TasksTables } from '../types.ts';
import { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import { readImportedWords } from './read-imported-words.ts';
import { WORK_MIGRATIONS } from './schema/work-migrations.ts';

// Keep the old feature name so the event owners and released migration identities still match.
export function createLegacyTasks() {
  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk', forget: 'never' },
      run: { shortIDPrefix: 'trn', forget: 'never' },
      settings: { shortIDPrefix: 'tse', forget: 'plain' },
    },
    migrations: WORK_MIGRATIONS,
  });

  return {
    feature: kit.feature({
      about: 'Retained records from before agents worked in ordinary threads.',
      operations: {},
    }),
    historyMessageTypes: new Map(
      Object.entries(TASK_MESSAGE_TYPES).map(([name, type]) => [`tasks.${name}`, type] as const),
    ),
    readImportedWords: kit.readPort(readImportedWords),
  };
}
