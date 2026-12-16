import { expect, test } from 'bun:test';
import { collectTaskPlan } from './collect-task-plan';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './test-utils/build-mock-v1-version-row';

test('it plans an armed schedule as a job on the newest task it ran as, and accounts for every other row', () => {
  const source = buildMockV1TaskSource({
    tasks: [
      {
        task_id: 'conv',
        is_conversation: 1,
        state: 'running',
        definition_id: null,
        created_sequence: 1,
        read_cursor: 0,
      },
      {
        task_id: 'digest-a',
        is_conversation: 0,
        state: 'waiting',
        definition_id: 'digest',
        created_sequence: 4,
        read_cursor: 9,
      },
      {
        task_id: 'digest-b',
        is_conversation: 0,
        state: 'waiting',
        definition_id: 'digest',
        created_sequence: 8,
        read_cursor: 12,
      },
      {
        task_id: 'errand',
        is_conversation: 0,
        state: 'done',
        definition_id: null,
        created_sequence: 10,
        read_cursor: 11,
      },
    ],
    runs: [
      { task_id: 'digest-b', ended_sequence: 11 },
      { task_id: 'errand', ended_sequence: 12 },
    ],
    messages: [{ to_task: 'digest-b', sent_sequence: 12 }],
    waits: [{ task_id: 'errand', wait_state: 'woken' }],
    timers: [{ task_id: 'errand', fired_sequence: 10, withdrawn_sequence: null }],
    versions: [
      {
        definition_hash: 'h-old',
        definition_id: 'digest',
        form: '{"name":"Digest","brief":"Old brief."}',
        files: '{}',
      },
      {
        definition_hash: 'h-new',
        definition_id: 'digest',
        form: '{"name":"Morning digest","brief":"Sum up the overnight mail."}',
        files: String.raw`{"tasks/digest/instructions.md":"Keep it short.\r\n\r\n"}`,
      },
    ],
    triggers: [
      {
        definition_id: 'digest',
        definition_hash: 'h-new',
        trigger:
          '{"schedule":{"every":"day","at":"07:30","zone":"Australia/Sydney","catchUp":"once"}}',
        after: Date.parse('2026-03-02T07:30:00+11:00'),
        hold_slot: null,
      },
    ],
  });

  expect(
    collectTaskPlan(source, { taskTools: ['notes_list', 'reminders_set'], ownerZone: null }),
  ).toStrictEqual({
    jobs: [
      {
        definitionID: 'digest',
        taskID: 'digest-b',
        name: 'Morning digest',
        brief: 'Sum up the overnight mail.\n\nKeep it short.',
        tools: ['notes_list', 'reminders_set'],
        trigger: {
          schedule: { every: 'day', at: '07:30', zone: 'Australia/Sydney', catchUp: 'once' },
        },
        afterMs: Date.parse('2026-03-02T07:30:00+11:00'),
      },
    ],
    refusals: [],
    excluded: [
      {
        table: 'tasks',
        reason: "the v1 conversation's own task row; v2's conversation needs none",
        rows: 1,
      },
      {
        table: 'tasks',
        reason: "a definition's earlier or unscheduled task; its runs stay in imported history",
        rows: 1,
      },
      {
        table: 'tasks',
        reason:
          "a scheduled task's row; its job keeps the task's ID, and its runs stay in imported history",
        rows: 1,
      },
      {
        table: 'tasks',
        reason: 'an ended task; its work and report stay in imported history',
        rows: 1,
      },
      {
        table: 'task_runs',
        reason: "a task run's index row; the run stays in imported history",
        rows: 2,
      },
      { table: 'task_messages', reason: 'a task message; it stays in imported history', rows: 1 },
      {
        table: 'task_waits',
        reason: 'a settled wait; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'timers',
        reason: 'a fired or withdrawn task timer; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'task_definition_versions',
        reason: 'a definition version no imported job runs; its records stay in imported history',
        rows: 1,
      },
    ],
  });
});

test.each([
  [
    'an open run',
    {
      tasks: [buildMockV1TaskRow({ state: 'done' })],
      runs: [{ task_id: 'errand', ended_sequence: null }],
    },
    'task-active',
  ],
  ['a running task', { tasks: [buildMockV1TaskRow({ state: 'running' })] }, 'task-active'],
  ['a paused task', { tasks: [buildMockV1TaskRow({ state: 'paused' })] }, 'task-active'],
  [
    'a delegated task that waits',
    { tasks: [buildMockV1TaskRow({ state: 'waiting' })] },
    'task-active',
  ],
  [
    'an open wait',
    {
      tasks: [buildMockV1TaskRow({ state: 'done' })],
      waits: [{ task_id: 'errand', wait_state: 'open' }],
    },
    'task-active',
  ],
  [
    'a timer still to fire',
    {
      tasks: [buildMockV1TaskRow({ state: 'done' })],
      timers: [{ task_id: 'errand', fired_sequence: null, withdrawn_sequence: null }],
    },
    'task-active',
  ],
  [
    'a snoozed schedule',
    {
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ hold_slot: 5 })],
    },
    'task-trigger-held',
  ],
  [
    'a schedule whose version is gone',
    { triggers: [buildMockV1TaskTriggerRow()] },
    'task-definition-missing',
  ],
  [
    'a schedule whose files v2 cannot read',
    {
      versions: [buildMockV1VersionRow({ files: 'not json' })],
      triggers: [buildMockV1TaskTriggerRow()],
    },
    'task-definition-missing',
  ],
  [
    'a schedule with a form v2 cannot read',
    {
      versions: [buildMockV1VersionRow({ form: '{"name":"Digest"}' })],
      triggers: [buildMockV1TaskTriggerRow()],
    },
    'task-definition-missing',
  ],
  [
    'a tool v2 has no match for',
    {
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"b","tools":["mcp__nixie__mail.send"]}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow()],
    },
    'task-tools-unknown',
  ],
  [
    "a schedule in the owner's zone with no zone given",
    {
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger: '{"schedule":{"every":"day","at":"07:30","zone":"owner","catchUp":"once"}}',
        }),
      ],
    },
    'task-trigger-unsupported',
  ],
  [
    'a trigger v2 cannot read',
    {
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ trigger: '{"when":"soon"}' })],
    },
    'task-trigger-unsupported',
  ],
  [
    'a message the scheduled task never read',
    {
      tasks: [
        buildMockV1TaskRow({
          task_id: 'digest-1',
          definition_id: 'digest',
          state: 'waiting',
          read_cursor: 3,
        }),
      ],
      messages: [{ to_task: 'digest-1', sent_sequence: 4 }],
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow()],
    },
    'task-message-unread',
  ],
])('it refuses %s', (_case, tables, code) => {
  const plan = collectTaskPlan(buildMockV1TaskSource(tables), {
    taskTools: ['notes_list'],
    ownerZone: null,
  });

  expect(plan.refusals).toStrictEqual([{ code, detail: expect.any(String) }]);
});

test('it refuses armed schedules when the build has no tasks feature', () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    {
      taskTools: null,
      ownerZone: null,
    },
  );

  expect(plan.refusals).toStrictEqual([
    { code: 'tasks-not-installed', detail: expect.stringContaining('1 armed task schedules') },
  ]);
});

test('it imports nothing and refuses nothing for a withdrawn schedule, an ended task and a read message', () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({
          task_id: 'digest-1',
          definition_id: 'digest',
          state: 'waiting',
          read_cursor: 4,
        }),
      ],
      messages: [{ to_task: 'digest-1', sent_sequence: 4 }],
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ definition_hash: null })],
    }),
    { taskTools: null, ownerZone: null },
  );

  expect({ jobs: plan.jobs, refusals: plan.refusals }).toStrictEqual({ jobs: [], refusals: [] });
});

test("it gives a listed v1 tool the v2 tool of the same name, without v1's prefix and dots", () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"b","tools":["mcp__nixie__notes.list","notes_list","reminders.set"]}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { taskTools: ['notes_list', 'reminders_set', 'mail_read'], ownerZone: null },
  );

  expect(plan.jobs.map((job) => job.tools)).toStrictEqual([['notes_list', 'reminders_set']]);
});

test('it starts a schedule that never ran on no task, and reads an owner-zone schedule in the zone given', () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger: '{"schedule":{"every":"day","at":"07:30","zone":"owner","catchUp":"once"}}',
        }),
      ],
    }),
    { taskTools: [], ownerZone: 'Australia/Sydney' },
  );

  expect(plan).toStrictEqual({
    jobs: [
      {
        definitionID: 'digest',
        taskID: null,
        name: 'Digest',
        brief: 'Sum up the mail.',
        tools: [],
        trigger: { schedule: { every: 'day', at: '07:30', zone: 'owner', catchUp: 'once' } },
        afterMs: 0,
      },
    ],
    refusals: [],
    excluded: [],
  });
});

test.each([
  ['fired', new Set(['digest']), Date.parse('2026-03-02T09:00:00+11:00')],
  ['not yet fired', new Set<string>(), 0],
])('it keeps a one-shot that has %s from its own time on', (_case, firedDefinitionIDs, afterMs) => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ trigger: '{"at":"2026-03-02T09:00:00+11:00"}' })],
      firedDefinitionIDs,
    }),
    { taskTools: [], ownerZone: null },
  );

  expect(plan.jobs.map((job) => job.afterMs)).toStrictEqual([afterMs]);
});
