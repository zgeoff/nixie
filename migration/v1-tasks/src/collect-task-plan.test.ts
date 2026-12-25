import { expect, test } from 'bun:test';
import { collectTaskPlan } from './collect-task-plan';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './test-utils/build-mock-v1-version-row';
import type { PlannedTask } from './types';

test('it plans an armed schedule as a task with the ID of the newest one it ran as, and accounts for every other row', () => {
  const source = buildMockV1TaskSource({
    tasks: [
      {
        task_id: 'conv',
        is_conversation: 1,
        state: 'running',
        definition_id: null,
        definition_hash: null,
        created_sequence: 1,
        read_cursor: 0,
      },
      {
        task_id: 'digest-a',
        is_conversation: 0,
        state: 'waiting',
        definition_id: 'digest',
        definition_hash: null,
        created_sequence: 4,
        read_cursor: 9,
      },
      {
        task_id: 'digest-b',
        is_conversation: 0,
        state: 'waiting',
        definition_id: 'digest',
        definition_hash: null,
        created_sequence: 8,
        read_cursor: 12,
      },
      {
        task_id: 'errand',
        is_conversation: 0,
        state: 'done',
        definition_id: null,
        definition_hash: null,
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
        form: '{"name":"Morning digest","brief":"Sum up the overnight mail.","tools":["task.list","task.message","task.report","notes.list"]}',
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
    collectTaskPlan(source, {
      taskTools: [
        { name: 'notes_list', operation: 'notes.list' },
        { name: 'reminders_set', operation: 'reminders.set' },
      ],
      ownerZone: null,
      toolRenames: {},
    }),
  ).toStrictEqual({
    tasks: [
      {
        definitionID: 'digest',
        v1TaskID: 'digest-b',
        name: 'Morning digest',
        brief: 'Sum up the overnight mail.\n\nKeep it short.',
        tools: ['notes.list'],
        isOngoing: false,
        context: { persona: true, memory: false },
        limits: {},
        caps: [],
        report: 'next-turn',
        hasOwnNotes: false,
        dropped: [],
        lostHolds: [],
        trigger: {
          schedule: { every: 'day', at: '07:30', zone: 'Australia/Sydney', catchUp: 'once' },
        },
        afterMs: Date.parse('2026-03-02T07:30:00+11:00'),
        definedBy: null,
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
          "a scheduled task's row; the task made from it takes its ID, and its runs stay in imported history",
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
        reason: 'a definition version no imported task runs; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'task_definition_versions',
        reason: 'the definition version that a task converts from',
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
          form: '{"name":"Digest","brief":"b","tools":["task.list","task.message","task.report","mail.send"]}',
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
    'task-zone-missing',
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
    taskTools: [{ name: 'notes_list', operation: 'notes.list' }],
    ownerZone: null,
    toolRenames: {},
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
      toolRenames: {},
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
    { taskTools: null, ownerZone: null, toolRenames: {} },
  );

  expect({ tasks: plan.tasks, refusals: plan.refusals }).toStrictEqual({ tasks: [], refusals: [] });
});

test.each([
  [
    'no tools, with a v2 match for v1 default time tool',
    undefined,
    ['notes_list', 'time_now'],
    ['time.now'],
  ],
  [
    'no tools, with no v2 match for the default set',
    undefined,
    ['notes_list', 'reminders_set'],
    [],
  ],
  [
    "a list with v1's base tools",
    ['task.list', 'task.message', 'task.report', 'notes.list'],
    ['notes_list', 'reminders_set'],
    ['notes.list'],
  ],
  [
    "a list with v1's base tools and the time tool",
    ['task.list', 'task.message', 'task.report', 'time.now'],
    ['notes_list', 'time_now'],
    ['time.now'],
  ],
  [
    'a list of SDK names',
    ['mcp__nixie__task_list', 'mcp__nixie__notes.list', 'notes_list', 'reminders.set'],
    ['notes_list', 'reminders_set', 'mail_read'],
    ['notes.list', 'reminders.set'],
  ],
])(
  'it gives a v1 definition with %s only the operations of the v2 tools that match',
  (_case, listed, taskTools, tools) => {
    const form = JSON.stringify({
      name: 'Digest',
      brief: 'b',
      ...(listed === undefined ? {} : { tools: listed }),
    });

    const plan = collectTaskPlan(
      buildMockV1TaskSource({
        versions: [buildMockV1VersionRow({ form })],
        triggers: [buildMockV1TaskTriggerRow()],
      }),
      {
        taskTools: taskTools.map((name) => ({ name, operation: name.replace('_', '.') })),
        ownerZone: null,
        toolRenames: {},
      },
    );

    expect(plan.tasks.map((task) => task.tools)).toStrictEqual([tools]);
  },
);

test("it gives a v1 tool that v2 renamed its v2 name, and still drops v1's base tools", () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"b","tools":["mcp__nixie__task.list","mcp__nixie__reminder.set","time.now"]}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    {
      taskTools: [
        { name: 'reminders_set', operation: 'reminders.set' },
        { name: 'time_now', operation: 'time.now' },
      ],
      ownerZone: null,
      toolRenames: { 'reminder.set': 'reminders_set', 'task.list': 'tasks_list' },
    },
  );

  expect({ refusals: plan.refusals, tools: plan.tasks.map((task) => task.tools) }).toStrictEqual({
    refusals: [],
    tools: [['reminders.set', 'time.now']],
  });
});

test("it names only the listed tools v2 has no match for, past v1's base tools", () => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"b","tools":["task.list","task.message","task.report","mail.send"]}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    {
      taskTools: [{ name: 'notes_list', operation: 'notes.list' }],
      ownerZone: null,
      toolRenames: {},
    },
  );

  expect(plan.refusals).toStrictEqual([
    {
      code: 'task-tools-unknown',
      detail: expect.stringMatching(/uses tools v2 has no match for: mail\.send\. /u),
    },
  ]);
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
    { taskTools: [], ownerZone: 'Australia/Sydney', toolRenames: {} },
  );

  expect(plan).toStrictEqual({
    tasks: [
      {
        definitionID: 'digest',
        v1TaskID: null,
        name: 'Digest',
        brief: 'Sum up the mail.',
        tools: [],
        isOngoing: false,
        context: { persona: true, memory: false },
        limits: {},
        caps: [],
        report: 'wake',
        hasOwnNotes: false,
        dropped: [],
        lostHolds: [],
        trigger: { schedule: { every: 'day', at: '07:30', zone: 'owner', catchUp: 'once' } },
        afterMs: 0,
        definedBy: null,
      },
    ],
    refusals: [],
    excluded: [
      {
        table: 'task_definition_versions',
        reason: 'the definition version that a task converts from',
        rows: 1,
      },
    ],
  });
});

test.each([
  ['fired', ['digest'], Date.parse('2026-03-02T09:00:00+11:00')],
  ['not yet fired', [], 0],
])('it keeps a one-shot that has %s from its own time on', (_case, keyDefinitionIDs, afterMs) => {
  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ trigger: '{"at":"2026-03-02T09:00:00+11:00"}' })],
      keyDefinitionIDs,
    }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect(plan.tasks.map((task) => task.afterMs)).toStrictEqual([afterMs]);
});

test('it records that the assistant defined a task whose v1 change in force came from the conversation', () => {
  const source = buildMockV1TaskSource({
    versions: [buildMockV1VersionRow()],
    triggers: [buildMockV1TaskTriggerRow()],
    changes: [
      {
        change_id: 'change-1',
        definition_id: 'digest',
        operation: 'add',
        definition_hash: 'h1',
        caller: 'conversation',
        state: 'in_force',
      },
      {
        change_id: 'change-0',
        definition_id: 'digest',
        operation: 'add',
        definition_hash: 'h0',
        caller: 'owner',
        state: 'superseded',
      },
    ],
  });

  expect(
    collectTaskPlan(source, { taskTools: [], ownerZone: 'UTC', toolRenames: {} }),
  ).toMatchObject({
    tasks: [{ definitionID: 'digest', definedBy: 'assistant' }],
    refusals: [],
    excluded: [
      {
        table: 'runtime_task_definitions',
        reason:
          "the change in force for an imported task; the task's first event names who made it",
        rows: 1,
      },
      {
        table: 'runtime_task_definitions',
        reason: 'a definition change no imported task runs; its records stay in imported history',
        rows: 1,
      },
      {
        table: 'task_definition_versions',
        reason: 'the definition version that a task converts from',
        rows: 1,
      },
    ],
  });
});

test('it refuses a schedule that runs another version than the change in force for its definition', () => {
  const source = buildMockV1TaskSource({
    versions: [buildMockV1VersionRow()],
    triggers: [buildMockV1TaskTriggerRow()],
    changes: [
      {
        change_id: 'change-2',
        definition_id: 'digest',
        operation: 'change',
        definition_hash: 'h2',
        caller: 'owner',
        state: 'in_force',
      },
    ],
  });

  expect(
    collectTaskPlan(source, { taskTools: [], ownerZone: 'UTC', toolRenames: {} }).refusals,
  ).toStrictEqual([
    { code: 'task-definition-mismatch', detail: expect.stringContaining('change-2') },
  ]);
});

test('it carries the turn and dollar limits a v1 definition set', () => {
  const form = '{"name":"Digest","brief":"b","limits":{"turns":5,"dollars":1.5}}';

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect(plan.tasks.map((task) => task.limits)).toStrictEqual([{ turns: 5, dollars: 1.5 }]);
});

test('it carries the cap on each tool that the task gets, and refuses caps it cannot read', () => {
  const plans = ['{"web.fetch":3,"mail.send":1}', '{"web.fetch":0}'].map((maxCalls) =>
    collectTaskPlan(
      buildMockV1TaskSource({
        versions: [
          buildMockV1VersionRow({
            form: `{"name":"Digest","brief":"b","tools":["web.fetch"],"maxCalls":${maxCalls}}`,
          }),
        ],
        triggers: [buildMockV1TaskTriggerRow()],
      }),
      {
        taskTools: [
          { name: 'web_fetch', operation: 'web.fetch' },
          { name: 'mail_send', operation: 'mail.send' },
        ],
        ownerZone: null,
        toolRenames: {},
      },
    ),
  );

  expect(
    plans.map((plan) => ({
      caps: plan.tasks.map((task) => task.caps),
      codes: plan.refusals.map((refusal) => refusal.code),
    })),
  ).toStrictEqual([
    { caps: [[{ tool: 'web_fetch', operation: 'web.fetch', most: 3 }]], codes: [] },
    { caps: [], codes: ['task-definition-missing'] },
  ]);
});

test.each<[string, object, PlannedTask['report']]>([
  ['left out', {}, 'next-turn'],
  ['next_turn', { report: 'next_turn' }, 'next-turn'],
  ['wake', { report: 'wake' }, 'wake'],
  ['none', { report: 'none' }, 'none'],
])('it carries a report setting of %s', (_case, setting, report) => {
  const form = JSON.stringify({ name: 'Digest', brief: 'b', ...setting });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect(plan.tasks.map((task) => task.report)).toStrictEqual([report]);
});

test('it names a cap that v2 has no place for, and own notes that a task with no trigger loses', () => {
  const version = buildMockV1VersionRow({
    form: '{"name":"Tides","brief":"b","memory":"self_notes","tools":["memory.remember"],"maxCalls":{"task.message":2}}',
  });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [version],
      tasks: [
        buildMockV1TaskRow({
          definition_id: version.definition_id,
          definition_hash: 'h1',
          state: 'waiting',
        }),
      ],
    }),
    {
      taskTools: [{ name: 'memory_remember', operation: 'memory.remember' }],
      ownerZone: null,
      toolRenames: {},
    },
  );

  const [task] = plan.tasks;

  expect({ dropped: task?.dropped, lostHolds: task?.lostHolds }).toStrictEqual({
    dropped: expect.arrayContaining([
      "writing the assistant's own notes, which v2 gives only to a task with a trigger",
    ]),
    lostHolds: ['its caps on task.message'],
  });
});

test('it plans an open task that only a message starts as an ongoing one with no trigger', () => {
  const version = buildMockV1VersionRow({
    form: '{"name":"Tides","brief":"Know the tides.","wakeable":true}',
  });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [version],
      tasks: [
        buildMockV1TaskRow({
          task_id: 'tides-1',
          definition_id: version.definition_id,
          definition_hash: 'h1',
          state: 'waiting',
        }),
      ],
    }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect({ tasks: plan.tasks, refusals: plan.refusals }).toStrictEqual({
    tasks: [expect.objectContaining({ v1TaskID: 'tides-1', isOngoing: true, trigger: null })],
    refusals: [],
  });
});

test('it names a disabled v1 definition among the rows it leaves out', () => {
  const form = '{"name":"Tides","brief":"b","enabled":false}';

  const plan = collectTaskPlan(
    buildMockV1TaskSource({ versions: [buildMockV1VersionRow({ form })] }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect(plan.excluded).toStrictEqual([
    {
      table: 'task_definition_versions',
      reason:
        'the disabled definition "Tides"; v2 keeps no disabled task, so create it in v2 to use it again',
      rows: 1,
    },
  ]);
});

test.each([
  ['continuing', true],
  ['fresh', false],
])('it plans a v1 definition whose context is %s as ongoing: %p', (context, isOngoing) => {
  const form = JSON.stringify({ name: 'Digest', brief: 'Sum up the mail.', context });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { taskTools: [], ownerZone: null, toolRenames: {} },
  );

  expect(plan.tasks.map((task) => task.isOngoing)).toStrictEqual([isOngoing]);
});

test.each([
  [
    'left out',
    {},
    {
      context: { persona: true, memory: false },
      tools: ['web.fetch'],
      hasOwnNotes: false,
      dropped: [],
    },
  ],
  [
    'none',
    { memory: 'none' },
    {
      context: { persona: true, memory: false },
      tools: ['web.fetch'],
      hasOwnNotes: false,
      dropped: [],
    },
  ],
  [
    'read',
    { memory: 'read' },
    {
      context: { persona: true, memory: true },
      tools: ['web.fetch', 'memory.recall'],
      hasOwnNotes: false,
      dropped: [
        'the tools memory.list_unused, moment.find, moment.read, proposal.list_pending, which v1 gave with memory and v2 has no match for',
      ],
    },
  ],
  [
    'self_notes',
    { memory: 'self_notes' },
    {
      context: { persona: true, memory: true },
      tools: ['web.fetch', 'memory.recall'],
      hasOwnNotes: false,
      dropped: [
        'the tools memory.list_unused, moment.find, moment.read, proposal.list_pending, which v1 gave with memory and v2 has no match for',
        'the tools memory.remember, memory.edit, memory.retopic, memory.retire, which v1 let write only self-notes, since in v2 they write any memory item',
      ],
    },
  ],
  [
    'self_notes, with a tool that writes memory it also lists',
    { memory: 'self_notes', tools: ['web.fetch', 'memory.remember'] },
    {
      context: { persona: true, memory: true },
      tools: ['web.fetch', 'memory.remember', 'memory.recall'],
      hasOwnNotes: true,
      dropped: [
        'the tools memory.list_unused, moment.find, moment.read, proposal.list_pending, which v1 gave with memory and v2 has no match for',
        'the tools memory.edit, memory.retopic, memory.retire, which v1 let write only self-notes, since in v2 they write any memory item',
      ],
    },
  ],
  [
    'read, with a memory tool it also lists',
    { memory: 'read', tools: ['memory.recall', 'web.fetch'] },
    {
      context: { persona: true, memory: true },
      tools: ['memory.recall', 'web.fetch'],
      hasOwnNotes: false,
      dropped: [
        'the tools memory.list_unused, moment.find, moment.read, proposal.list_pending, which v1 gave with memory and v2 has no match for',
      ],
    },
  ],
])('it plans what v1 gave a task whose memory is %s', (_case, setting, expected) => {
  const form = JSON.stringify({ name: 'Tides', brief: 'b', tools: ['web.fetch'], ...setting });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    {
      taskTools: [
        { name: 'web_fetch', operation: 'web.fetch' },
        { name: 'memory_recall', operation: 'memory.recall' },
        { name: 'memory_remember', operation: 'memory.remember' },
        { name: 'memory_edit', operation: 'memory.edit' },
        { name: 'memory_retire', operation: 'memory.retire' },
        { name: 'memory_restore', operation: 'memory.restore' },
      ],
      ownerZone: null,
      toolRenames: {},
    },
  );

  expect(
    plan.tasks.map((task) => ({
      context: task.context,
      tools: task.tools,
      hasOwnNotes: task.hasOwnNotes,
      dropped: task.dropped,
    })),
  ).toStrictEqual([expected]);
});

test.each([
  ['persona', { persona: 'none' }, []],
  [
    'model',
    { model: 'heron' },
    ['the model heron, so it runs on the usual one until you pick another on its page'],
  ],
  [
    'wakeable',
    { wakeable: true },
    ['a message starting it between runs, since v2 keeps the message for its next start'],
  ],
  ['wakeable on a task that keeps its context', { wakeable: true, context: 'continuing' }, []],
  [
    'no wakes on a task that keeps its context',
    { wakeable: false, context: 'continuing' },
    ['holding a message for its next run, since a message can start an ongoing v2 task at once'],
  ],
  ['step', { step: { file: 'gauge.ts', api: 1 } }, ['the step file gauge.ts, which v2 never runs']],
  [
    'destinations',
    { destinations: ['quay.test', 'pier.test'] },
    ['the destinations quay.test, pier.test, since v2 keeps no list of them for a task'],
  ],
  [
    'reportShape',
    { reportShape: { fields: { height: { type: 'number' } } } },
    ['the fields its report must hold, since a v2 report is plain text'],
  ],
  [
    'nothing away from the default',
    {
      persona: 'default',
      skills: [],
      wakeable: false,
      step: null,
      destinations: [],
      connections: {},
      reportShape: null,
    },
    [],
  ],
])(
  'it plans a task that names what v2 drops of a definition with %s',
  (_case, setting, dropped) => {
    const form = JSON.stringify({ name: 'Tides', brief: 'b', ...setting });

    const plan = collectTaskPlan(
      buildMockV1TaskSource({
        versions: [buildMockV1VersionRow({ form })],
        triggers: [buildMockV1TaskTriggerRow()],
      }),
      { taskTools: [], ownerZone: null, toolRenames: {} },
    );

    expect({
      dropped: plan.tasks.map((task) => task.dropped),
      refusals: plan.refusals,
    }).toStrictEqual({ dropped: [dropped], refusals: [] });
  },
);

test.each([
  ['skills', { skills: ['tides', 'knots'] }, ['its list of skills (tides, knots)']],
  [
    'no skills and the tool that reads them',
    { tools: ['skills.read'] },
    ['reading no skill, since its definition lists none'],
  ],
  [
    'connections',
    { connections: { 'mail.send': ['k7'], 'mail.find': [] } },
    ['the connections of each tool (mail.send: k7; mail.find: none)'],
  ],
  [
    'a cap on a tool that v2 caps for no task',
    { maxCalls: { 'task.message': 2 } },
    ['its caps on task.message'],
  ],
  ['a cap on reports', { maxCalls: { 'task.report': 1 } }, []],
  ['no hold of its own', { skills: [], connections: {} }, []],
])('it names what v2 could not hold a task to for a definition with %s', (_case, setting, lost) => {
  const form = JSON.stringify({ name: 'Tides', brief: 'b', ...setting });

  const plan = collectTaskPlan(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    {
      taskTools: [{ name: 'skills_read', operation: 'skills.read' }],
      ownerZone: null,
      toolRenames: {},
    },
  );

  expect(plan.tasks.map((task) => task.lostHolds)).toStrictEqual([lost]);
});
