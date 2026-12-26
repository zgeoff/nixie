import { expect, onTestFinished, test } from 'bun:test';
import { readV1TaskSource } from '../read-v1-task-source';
import { buildMockV1TaskRow } from './build-mock-v1-task-row';
import { buildMockV1TaskSource } from './build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './build-mock-v1-version-row';
import { seedV1TaskSource } from './seed-v1-task-source';

test('it writes every task table and reads each row back through the source', () => {
  const data = buildMockV1TaskSource({
    tasks: [buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest', state: 'waiting' })],
    runs: [{ task_id: 'digest-1', ended_sequence: 7 }],
    messages: [{ to_task: 'digest-1', sent_sequence: 6 }],
    waits: [{ task_id: 'digest-1', wait_state: 'woken' }],
    timers: [{ task_id: 'digest-1', fired_sequence: 5, withdrawn_sequence: null }],
    versions: [buildMockV1VersionRow()],
    triggers: [buildMockV1TaskTriggerRow({ hold_slot: 9 })],
    keyDefinitionIDs: ['digest'],
    headAtMs: 5000,
    folderTasks: [{ definition_id: 'digest', definition_hash: 'h1' }],
  });

  const seeded = seedV1TaskSource(data, 5000);

  onTestFinished(() => {
    seeded.close();
  });

  const source = seeded.source;

  expect({ head: source.head, read: readV1TaskSource(source) }).toStrictEqual({
    head: { recordedAtMs: 5000 },
    read: data,
  });
});
