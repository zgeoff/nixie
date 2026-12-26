import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { collectTaskPlan } from './collect-task-plan';
import { readV1TaskSource } from './read-v1-task-source';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildV1TaskContents } from './test-utils/build-v1-task-contents';

function setupTest(change: string) {
  const contents = buildV1TaskContents(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ state: 'waiting', read_cursor: 4 })],
      startedTasks: [{ task_id: 'errand', options: '{}', is_disposable: false }],
    }),
  );

  const seeded = createV1TestSource({
    records: [],
    extraSQL: [
      ...contents.extraSQL,
      `INSERT INTO records (sequence, recorded_at, kind, thread, snapshot_hash, payload) VALUES
       (4, 4, 'task_message', 'errand', 'snapshot', '{}'),
       (5, 5, 'task.run_opened', 'errand', 'snapshot', '{"taskID":"errand","runID":"trip"}'),
       (6, 6, 'task.step_committed', 'errand', 'snapshot',
        '{"taskID":"errand","nextState":"waiting","readCursor":4,"timers":[],"sessionBoundary":null}')`,
      'UPDATE tasks SET last_inbox_sequence = 4',
      "INSERT INTO task_runs (run_id, task_id, opened_sequence) VALUES ('trip', 'errand', 5)",
      'CREATE TABLE wake_rules (target_task_id TEXT, ended_at INTEGER, expires_at INTEGER)',
      'CREATE TABLE wake_held (target_task_id TEXT)',
      change,
    ],
    headAtMs: 10,
  });

  onTestFinished(seeded.close);

  return collectTaskPlan(readV1TaskSource(seeded.source), {
    taskTools: [],
    ownerZone: null,
    toolRenames: {},
  });
}

test('it keeps a started task whose open run went idle after its last step', () => {
  const plan = setupTest("INSERT INTO wake_rules VALUES ('errand', NULL, 9)");

  expect({ tasks: plan.tasks, refusals: plan.refusals }).toStrictEqual({
    tasks: [expect.objectContaining({ v1TaskID: 'errand', isOngoing: true, trigger: null })],
    refusals: [],
  });
});

test.each([
  ['a disposable task', "DELETE FROM records WHERE kind = 'task.mark_set'"],
  ['a step in progress', "UPDATE tasks SET started_step_key = 'step'"],
  ['an unread input', 'UPDATE tasks SET last_inbox_sequence = 5'],
  ['an unfinished report', "UPDATE task_runs SET report_id = 'report'"],
  ['a different run', "UPDATE task_runs SET run_id = 'other'"],
  [
    'a different task',
    "UPDATE records SET payload = json_set(payload, '$.taskID', 'other') WHERE sequence = 6",
  ],
  ['a definition', "UPDATE tasks SET definition_id = 'weekly'"],
  ['an unread message', "INSERT INTO task_messages (to_task, sent_sequence) VALUES ('errand',5)"],
  [
    'a later step',
    "INSERT INTO records (recorded_at, kind, thread, snapshot_hash, payload) VALUES (7,'task.step_started','errand','snapshot','{}')",
  ],
  [
    'a timer in the commit',
    "UPDATE records SET payload = json_set(payload, '$.timers',json('[{}]')) WHERE sequence = 6",
  ],
  ['a missing commit', 'DELETE FROM records WHERE sequence = 6'],
  [
    'an open proposal wait',
    "INSERT INTO task_waits (task_id, wait_state) VALUES ('errand','open')",
  ],
  ['a timer', "INSERT INTO timers (task_id) VALUES ('errand')"],
  ['a live mail wait', "INSERT INTO wake_rules VALUES ('errand', NULL, 11)"],
  ['a held arrival', "INSERT INTO wake_held VALUES ('errand')"],
])('it still refuses an open run with %s', (_, change) => {
  expect(setupTest(change).refusals).toStrictEqual([
    expect.objectContaining({ code: 'task-active' }),
  ]);
});
