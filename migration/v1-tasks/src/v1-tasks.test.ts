import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import { EVENTS_OWNER } from '@heynixie/events';
import { capabilityAllExcept, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { createTasks } from '@heynixie/tasks';
import type { PickedSkills } from '@heynixie/tasks';
import { TIME_OPERATIONS, createTime } from '@heynixie/time';
import type {
  ConversionReport,
  ConversionResult,
  ConversionSession,
  StagedStore,
} from '@heynixie/v1-import/extension';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './test-utils/build-mock-v1-version-row';
import { seedV1TaskSource } from './test-utils/seed-v1-task-source';
import type { V1TaskSource } from './types';
import { v1Tasks } from './v1-tasks';
import type { CarriedTask } from './v1-tasks';

interface Act {
  readonly role: 'owner' | 'assistant';
  readonly operation: string;
  readonly input: unknown;
}

async function setupTest(data: V1TaskSource, answer: ConversionResult) {
  const nowMs = Date.parse('2026-03-02T08:00:00+11:00');
  const folder = mkdtempSync(join(tmpdir(), 'v1-tasks-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const v1ConfigFile = join(folder, 'config.yaml');

  // v1's config file, which sets nothing for tasks until a test writes one that does.
  writeFileSync(v1ConfigFile, 'models: {}\n');

  const seeded = seedV1TaskSource(data, nowMs);

  onTestFinished(() => {
    seeded.close();
  });

  const owner = { id: 'owner', label: 'Owner' };
  const assistant = { id: 'assistant', label: 'Assistant' };
  const carried: { task: CarriedTask | null } = { task: null };
  const readCarriedAfterMs = () => carried.task?.afterMs ?? null;

  const taskTools = [
    { name: 'notes_list', operation: 'notes.list' },
    { name: 'gmail_search', operation: 'google.mail-search' },
    { name: 'gmail_send', operation: 'google.mail-send' },
  ];

  const conversing = createTestConversation({
    ownerID: owner.id,
    assistantID: assistant.id,
    zone: 'Australia/Sydney',
    replies: [{ text: 'Done.' }, { text: 'Done.' }, { text: 'Done.' }, { text: 'Done.' }],
    operationsFor: () => [
      ...taskTools.map((tool) => tool.operation),
      'time.at',
      'time.repeats',
      'conversation.quiet',
    ],
    readCarriedAfterMs,
  });

  // The conversion build's tasks feature, which takes what the importer carries over.
  const working = createTasks({
    threadID: 'conversation',
    toToolName: (operation) => operation,
    listTriggers: () => [
      { name: 'time.at', description: 'One time.' },
      { name: 'time.repeats', description: 'Times that repeat.' },
      { name: 'conversation.quiet', description: 'A quiet conversation.' },
    ],
    settingTools: { memoryReads: [], memoryWrites: [], skillReads: [], starterReads: [] },
    listModels: () => Promise.resolve([{ name: 'heron', about: 'A quick one.' }]),
    pickSkills: (_wired, _action, names) => {
      const skills = ['tides', 'screens:widgets'];
      const unknown = names.filter((name) => !skills.includes(name));

      const picked: PickedSkills =
        unknown.length === 0 ? { kind: 'found' } : { kind: 'unknown', unknown, skills };

      return Promise.resolve(picked);
    },
    accounts: {
      types: ['google.account'],
      list: () =>
        Promise.resolve([
          { type: 'google.account', id: 'conn-work', name: 'wren@work.example', connectedAtMs: 0 },
          { type: 'google.account', id: 'conn-home', name: 'wren@home.example', connectedAtMs: 0 },
        ]),
    },
    listTools: () =>
      taskTools.map((tool) => ({
        name: tool.name,
        operation: tool.operation,
        broughtBy: null,
        canRun: true,
      })),
    renderSystem: () => Promise.resolve('Do the work.'),
    time: TIME_OPERATIONS,
    readCarriedTaskID: () => carried.task?.taskID ?? null,
    ownerName: 'Robin',
    isOwner: (actor) => actor.id === owner.id,
    findPrice: () => Promise.resolve(null),
    rules: null,
  });

  const timing = createTime({
    readZone: () => Promise.resolve('Australia/Sydney'),
    readZoneSource: () => Promise.resolve('settings'),
    readCarriedAfterMs,
  });

  const features = [working.feature, timing.feature, ...conversing.features] as const;

  const testHost = await startTestHost({
    features,
    services: conversing.services,
    actors: [owner, assistant],
    startMs: nowMs,
    workers: 'running',
  });

  await testHost.host.writePorts((wired) => conversing.open(wired));

  const ownerCapability = capabilityAllExcept(
    testHost.host,
    { features, services: conversing.services },
    owner,
    ['tasks.message', 'tasks.send'],
  );

  const acts: Act[] = [];

  // What the models and skills features answer, which this host doesn't hold.
  const reads = new Map<string, unknown>([
    ['models.read', { taskModels: { heron: { about: 'A quick one.' } } }],
    ['skills.list', { skills: [{ name: 'tides' }, { name: 'screens:widgets' }] }],
  ]);

  // The importer's own tests answer each act as told, so each outcome is reached directly.
  const session: ConversionSession = {
    act: (role, operation, input) => {
      if (reads.has(operation)) {
        return Promise.resolve({ kind: 'done', value: reads.get(operation) });
      }

      acts.push({ role, operation, input });

      return Promise.resolve(answer);
    },
  };

  // The conversion window on the staged tasks feature, as the conversion build runs it.
  const hostSession: ConversionSession = {
    act: async (_role, operation, input) => {
      if (reads.has(operation)) {
        return { kind: 'done', value: reads.get(operation) };
      }

      const result = await (
        operation.startsWith('kernel.')
          ? testHost.host.capability(owner, ['kernel.pause'])
          : ownerCapability
      ).actByName(operation, input);

      return result.kind === 'done'
        ? { kind: 'done', value: result.value }
        : { kind: 'refused', detail: JSON.stringify(result) };
    },
  };

  const handedTasks: ReadonlyMap<string, string>[] = [];
  const carriedTasks: (CarriedTask | null)[] = [];

  const importer = v1Tasks({
    taskTools,
    ownerZone: 'Australia/Sydney',
    toolRenames: {},
    onTasks: (taskIDs) => {
      handedTasks.push(taskIDs);
    },
    carryTask: (task) => {
      carriedTasks.push(task);

      carried.task = task;
    },
    readAccountIDs: () => new Set(['conn-work', 'conn-home']),
    readNowMs: () => nowMs,
    v1ConfigFile,
  });

  // The tasks run writes nothing, so a staged store that it touches fails the test.
  const untouched: StagedStore = {
    write: () => Promise.reject(new Error('the tasks run wrote to the staged store')),
    read: () => Promise.reject(new Error('the tasks run read the staged store')),
    eventIDOf: () => '',
    fingerprint: () => '',
    actors: { ownerID: 'owner', assistantID: 'assistant', systemID: 'system' },
  };

  return {
    source: seeded.source,
    clock: testHost.clock,
    acts,
    handedTasks,
    carriedTasks,
    check: () => importer.check(seeded.source),
    run: () => importer.run(seeded.source, untouched),
    countRows: (table: string) => seeded.source.all(`SELECT count(*) AS count FROM ${table}`),
    convert: (): Promise<ConversionReport> => {
      invariant(importer.convert !== undefined, 'the tasks importer converts');

      return importer.convert(seeded.source, session);
    },
    convertOnHost: (): Promise<ConversionReport> => {
      invariant(importer.convert !== undefined, 'the tasks importer converts');

      return importer.convert(seeded.source, hostSession);
    },
    isAccepted: (input: unknown) =>
      working.feature.operations['tasks.create'].input.safeParse(input).success,
    readTasks: async () => {
      const result = await ownerCapability.act('tasks.list', { include: 'all' });

      invariant(result.kind === 'done', 'the owner lists tasks');

      return result.value.tasks;
    },

    readTask: async (taskID: string) => {
      const result = await ownerCapability.actByName('tasks.read', { taskID });

      invariant(result.kind === 'done', 'the owner reads a task');

      return working.feature.operations['tasks.read'].output.parse(result.value);
    },

    countRuns: async (taskID: string) => {
      const result = await ownerCapability.actByName('tasks.runs', { taskID });

      invariant(result.kind === 'done', 'the owner reads the runs of a task');

      return working.feature.operations['tasks.runs'].output.parse(result.value).runs.length;
    },
    postToTask: (taskID: string, text: string) =>
      ownerCapability.actByName('tasks.post', { to: taskID, text }),

    // The threads that tasks opened, by their IDs.
    listTaskThreads: async () => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .where('kind', '=', 'threads.opened')
          .where('subject_id', 'like', 'tasks/%')
          .select('subject_id')
          .execute(),
      );

      return rows.map((row) => row.subject_id);
    },
    writeV1Config: (text: string) => {
      writeFileSync(v1ConfigFile, text);
    },
    readWakeLimit: async () => {
      const result = await ownerCapability.act('tasks.read-wake-limit', {});

      invariant(result.kind === 'done', 'the owner reads the wake limit');

      return result.value;
    },
  };
}

test('it carries an armed v1 schedule over through tasks.create as its definer, with an input the operation takes', async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest', state: 'waiting' }),
      ],
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect({
    report,
    acts: ctx.acts.map((act) => ({ role: act.role, operation: act.operation })),
    isAccepted: ctx.acts.map((act) => ctx.isAccepted(act.input)),
    handedTasks: ctx.handedTasks,
    carriedTasks: ctx.carriedTasks,
  }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'v1 task schedule digest',
          detail:
            'created as a task, counting from 2026-03-01T12:00Z, when v1 last handled it; no run fell due since',
        },
      ],
      pending: [],
      unrepresentable: [],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 1,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
    },
    acts: [{ role: 'owner', operation: 'tasks.create' }],
    isAccepted: [true],
    handedTasks: [new Map([['digest', 'task-1']])],
    carriedTasks: [{ afterMs: Date.parse('2026-03-01T12:00:00Z'), taskID: 'digest-1' }, null],
  });
});

test('it brings a task over with its model, skills, accounts and report', async () => {
  const form = JSON.stringify({
    name: 'Digest',
    brief: 'Sum up the mail.',
    tools: ['notes.list'],
    model: 'heron',
    skills: ['devices:widgets', 'knots', 'tides'],
    connections: { 'notes.list': ['k7'] },
    maxCalls: { 'notes.list': 2 },
    report: 'none',
  });

  const after = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      connections: [{ short_id: 'k7', connection_id: 'conn-work' }],
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow({ after })],
    }),
    { kind: 'done', value: null },
  );

  const report = await ctx.convertOnHost();
  const listed = await ctx.readTasks();
  const tasks = await Promise.all(listed.map((task) => ctx.readTask(task.taskID)));

  expect({
    applied: report.applied,
    tasks: tasks.map((task) => ({
      state: task.state,
      model: task.model,
      skills: task.skills,
      accounts: task.accounts,
      reports: task.reports,
    })),
  }).toStrictEqual({
    applied: [
      {
        what: 'v1 task schedule digest',
        detail: expect.toEndWith(
          "Its v1 definition set what v2 leaves out: the skill knots, which v2 doesn't have; its caps on the calls of notes.list in a run, since v2 sets no cap on the calls of one task",
        ),
      },
    ],
    tasks: [
      {
        state: 'waiting',
        model: 'heron',
        skills: ['screens:widgets', 'tides'],
        accounts: ['wren@work.example'],
        reports: 'none',
      },
    ],
  });
});

test('it brings over a task that was turned off as paused', async () => {
  const schedule = { every: 'day', at: '20:00', zone: 'UTC', catchUp: 'once' };

  const form = JSON.stringify({
    name: 'Digest',
    brief: 'Sum up the mail.',
    enabled: false,
    trigger: { schedule },
  });

  const after = Date.parse('2026-03-01T20:30:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow({ definition_hash: null, after })],
    }),
    { kind: 'done', value: null },
  );

  const run = await ctx.run();
  const report = await ctx.convertOnHost();

  ctx.clock.advance(2 * 86_400_000);

  await waitForQuiet();

  const tasks = await ctx.readTasks();

  expect({
    report,
    withdrawn: run.accounted['trigger_definitions'],
    tasks: tasks.map((task) => ({ state: task.state, startsOn: task.startsOn })),
    threads: await ctx.listTaskThreads(),
  }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'v1 task schedule digest',
          detail:
            'created as a task and paused, because it was turned off in v1. To turn it on, resume it on its page',
        },
      ],
      pending: [],
      unrepresentable: [],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
    },
    withdrawn: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    tasks: [{ state: 'paused', startsOn: 'time.repeats' }],
    threads: [],
  });
});

test('it brings over a task that was kept open, and starts nothing until a message comes', async () => {
  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          definition_hash: 'h2',
          definition_id: 'tides',
          form: '{"name":"Tides","brief":"Know the tides.","wakeable":true,"report":"none"}',
        }),
      ],
      tasks: [
        buildMockV1TaskRow({
          task_id: 'tides-1',
          definition_id: 'tides',
          definition_hash: 'h2',
          state: 'waiting',
        }),
      ],
    }),
    { kind: 'done', value: null },
  );

  await ctx.convertOnHost();

  ctx.clock.advance(2 * 86_400_000);

  await waitForQuiet();

  const before = await ctx.countRuns('tides-1');

  await ctx.postToTask('tides-1', 'When is high water?');

  await waitFor(async () => {
    const count = await ctx.countRuns('tides-1');

    expect(count).toBe(1);
  });

  const tasks = await ctx.readTasks();

  expect({
    before,
    tasks: tasks.map((task) => ({ taskID: String(task.taskID), isOngoing: task.isOngoing })),
  }).toStrictEqual({ before: 0, tasks: [{ taskID: 'tides-1', isOngoing: true }] });
});

test('it carries a report that stays and an open task that only a message starts, as they were in v1', async () => {
  const after = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"Sum up the mail.","tools":["notes.list"],"report":"none"}',
        }),
        buildMockV1VersionRow({
          definition_hash: 'h2',
          definition_id: 'tides',
          form: '{"name":"Tides","brief":"Know the tides.","wakeable":true}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow({ after })],
      tasks: [
        buildMockV1TaskRow({
          task_id: 'tides-1',
          definition_id: 'tides',
          definition_hash: 'h2',
          state: 'waiting',
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'tides-1' } },
  );

  const report = await ctx.convertOnHost();
  const listed = await ctx.readTasks();
  const tasks = await Promise.all(listed.map((task) => ctx.readTask(task.taskID)));

  expect({
    applied: report.applied,
    rows: report.accounted,
    tasks: tasks.map((task) => ({
      taskID: String(task.taskID),
      isOngoing: task.isOngoing,
      startsOn: task.startsOn,
      run: task.run,
      reports: task.reports,
    })),
  }).toStrictEqual({
    applied: [
      { what: 'v1 task schedule digest', detail: expect.stringContaining('no run fell due since') },
      {
        what: 'v1 task tides, which a message starts',
        detail: 'created as a task, which rests until you write to it',
      },
    ],
    rows: {
      trigger_definitions: {
        kind: 'rows',
        imported: 1,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
    tasks: [
      {
        taskID: expect.any(String),
        isOngoing: false,
        startsOn: 'time.repeats',
        run: null,
        reports: 'none',
      },
      {
        taskID: 'tides-1',
        isOngoing: true,
        startsOn: null,
        run: null,
        reports: 'next-turn',
      },
    ],
  });
});

test('it lists a schedule the policy asks about as pending, with no catch-up, and its newest v1 task as kept by no task', async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest' })],
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'asked', questionShortID: 'q1ab' },
  );

  const report = await ctx.convert();

  expect({ report, handedTasks: ctx.handedTasks }).toStrictEqual({
    report: {
      applied: [],
      pending: [
        {
          what: 'v1 task schedule digest',
          detail:
            'waits for the owner as question q1ab; once approved, its task counts its times from then, so no run that fell due since v1 last handled it at 2026-03-01T12:00Z runs',
        },
      ],
      unrepresentable: [
        {
          what: 'v1 task digest-1',
          detail:
            "its schedule digest didn't convert to a task, so any of its files stay under tasks/digest-1 with no task to reach them, and its history stays in imported history",
        },
      ],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 1,
          unrepresentable: 0,
        },
      },
    },
    handedTasks: [new Map()],
  });
});

test('it tells, for a converted task, how many runs fell due since v1 last handled it and that it runs once', async () => {
  const afterMs = Date.parse('2026-02-26T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger: '{"schedule":{"every":"day","at":"20:00","zone":"UTC","catchUp":"once"}}',
          after: afterMs,
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect(report.applied).toStrictEqual([
    {
      what: 'v1 task schedule digest',
      detail:
        'created as a task, counting from 2026-02-26T12:00Z, when v1 last handled it; 4 runs fell due since, and the task runs once for the newest when nixie starts',
    },
  ]);
});

test('it tells when a converted quiet-time task runs', async () => {
  const afterMs = Date.parse('2026-03-01T08:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger:
            '{"schedule":{"every":"day","window":{"from":"20:00","until":"23:00"},"idleMinutes":30,"zone":"owner","catchUp":"once"}}',
          after: afterMs,
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect(report.applied).toStrictEqual([
    {
      what: 'v1 task schedule digest',
      detail:
        'created as a task, counting from 2026-03-01T08:00Z, when v1 last handled it; it runs once the conversation has been quiet for 30 minutes between 20:00 and 23:00',
    },
  ]);
});

test('it lists the newest v1 task of a one-time schedule that already ran as kept by no task', async () => {
  const afterMs = Date.parse('2026-02-20T09:00:00+11:00');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ task_id: 'dentist-1', definition_id: 'digest' })],
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger: '{"at":"2026-02-20T09:00:00+11:00"}',
          after: afterMs,
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [],
      pending: [],
      unrepresentable: [
        {
          what: 'v1 task dentist-1',
          detail:
            'its one-time schedule digest already ran and becomes no task, so any of its files stay under tasks/dentist-1 with no task to reach them, and its history stays in imported history',
        },
      ],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
    },
    acts: [],
  });
});

test('it lists a windowed v1 schedule as unrepresentable, and acts nothing for it', async () => {
  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          trigger:
            '{"schedule":{"every":"day","window":{"from":"09:00","until":"11:00"},"zone":"owner","catchUp":"once"}}',
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect({ report, acts: ctx.acts }).toStrictEqual({
    report: {
      applied: [],
      pending: [],
      unrepresentable: [{ what: 'v1 task schedule digest', detail: expect.any(String) }],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 0,
          skipped: 0,
          pending: 0,
          unrepresentable: 1,
        },
      },
    },
    acts: [],
  });
});

test('it carries a v1 window that waits for a quiet conversation over as a quiet wait, which tasks.create accepts', async () => {
  const afterMs = Date.parse('2026-02-27T09:00:00+11:00');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [
        buildMockV1TaskTriggerRow({
          after: afterMs,
          trigger:
            '{"schedule":{"every":"day","window":{"from":"09:00","until":"17:00"},"idleMinutes":30,"zone":"owner","catchUp":"once"}}',
        }),
      ],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  await ctx.convert();

  expect({
    inputs: ctx.acts.map((act) => act.input),
    isAccepted: ctx.acts.map((act) => ctx.isAccepted(act.input)),
  }).toStrictEqual({
    inputs: [
      expect.objectContaining({
        actions: ['conversation.quiet'],
        when: {
          on: 'conversation.quiet',
          match: { from: '09:00', to: '17:00', quietMinutes: 30 },
        },
      }),
    ],
    isAccepted: [true],
  });
});

test('it lists a schedule the operation refuses as unrepresentable, with the reason', async () => {
  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { kind: 'invalid', detail: 'name is too long' },
  );

  const report = await ctx.convert();

  expect(report.unrepresentable).toStrictEqual([
    { what: 'v1 task schedule digest', detail: 'invalid: name is too long' },
  ]);
});

test('it refuses a source whose task rows lack the columns it reads, before any write', async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  const importer = v1Tasks({
    taskTools: [],
    ownerZone: null,
    toolRenames: {},
    onTasks: () => {},
    carryTask: () => {},
    readAccountIDs: () => new Set(),
    readNowMs: () => 0,
    v1ConfigFile: null,
  });

  const refusals = await importer.check({ ...ctx.source, all: () => [{ wrong: 1 }] });

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('task_id') },
  ]);
});

test('it lets a v1 come in while the task of an open coding session waits', async () => {
  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ state: 'waiting' })],
      runs: [{ task_id: 'errand', ended_sequence: null }],
      codingTasks: [{ task_id: 'errand', is_open: true }],
    }),
    { kind: 'done', value: null },
  );

  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([]);
});

test('it accounts for every row of each table it reads, between its run and its conversion', async () => {
  const afterMs = Date.parse('2026-02-27T07:30:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({
          task_id: 'digest-1',
          definition_id: 'digest',
          state: 'done',
          read_cursor: 10,
        }),
      ],
      runs: [{ task_id: 'digest-1', ended_sequence: 7 }],
      messages: [{ to_task: 'digest-1', sent_sequence: 6 }],
      waits: [{ task_id: 'digest-1', wait_state: 'woken' }],
      timers: [{ task_id: 'digest-1', fired_sequence: 5, withdrawn_sequence: null }],
      versions: [
        buildMockV1VersionRow(),
        buildMockV1VersionRow({ definition_hash: 'h0' }),
        buildMockV1VersionRow({
          definition_hash: 'h2',
          definition_id: 'dentist',
          form: '{"name":"Dentist","brief":"Remind me of the dentist."}',
        }),
      ],
      triggers: [
        buildMockV1TaskTriggerRow({ after: afterMs }),
        buildMockV1TaskTriggerRow({
          definition_id: 'dentist',
          definition_hash: 'h2',
          trigger: '{"at":"2026-03-01T09:00:00+11:00"}',
        }),
        buildMockV1TaskTriggerRow({ definition_id: 'post', definition_hash: null }),
      ],
      keyDefinitionIDs: ['dentist'],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.run();
  const converted = await ctx.convert();

  const rows = Object.fromEntries(
    [
      'tasks',
      'task_runs',
      'task_messages',
      'task_waits',
      'timers',
      'task_definition_versions',
      'runtime_task_definitions',
      'trigger_definitions',
      'trigger_keys',
    ].map((table) => [table, ctx.countRows(table)]),
  );

  expect({ run: report.accounted, converted: converted.accounted, rows }).toStrictEqual({
    run: {
      tasks: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      task_runs: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      task_messages: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      task_waits: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      timers: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      task_definition_versions: {
        kind: 'rows',
        imported: 0,
        skipped: 3,
        pending: 0,
        unrepresentable: 0,
      },
      runtime_task_definitions: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
      trigger_definitions: {
        kind: 'rows',
        imported: 0,
        skipped: 2,
        pending: 0,
        unrepresentable: 0,
      },
      trigger_keys: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    },
    converted: {
      trigger_definitions: {
        kind: 'rows',
        imported: 1,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
    rows: {
      tasks: [{ count: 1 }],
      task_runs: [{ count: 1 }],
      task_messages: [{ count: 1 }],
      task_waits: [{ count: 1 }],
      timers: [{ count: 1 }],
      task_definition_versions: [{ count: 3 }],
      runtime_task_definitions: [{ count: 0 }],
      trigger_definitions: [{ count: 3 }],
      trigger_keys: [{ count: 1 }],
    },
  });
});

test('it gives a v1 schedule with no tools a task with none, never every task tool', async () => {
  const afterMs = Date.parse('2026-02-27T07:30:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  await ctx.convert();

  expect(ctx.acts.map((act) => act.input)).toStrictEqual([
    {
      name: 'Digest',
      brief: 'Sum up the mail.',
      actions: [],
      context: { memory: false },
      report: 'wake',
      when: {
        on: 'time.repeats',
        match: {
          schedule: {
            repeat: { frequency: 'daily', at: ['07:30'] },
            zone: 'UTC',
            catchUp: 'once',
          },
        },
      },
    },
  ]);
});

test('it gives a task whose name an earlier one took a number after it, and both keep their times', async () => {
  // v1 handled each the day before, so no long run of past times is walked.
  const after = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow(),
        buildMockV1VersionRow({ definition_hash: 'h2', definition_id: 'evening-digest' }),
      ],
      triggers: [
        buildMockV1TaskTriggerRow({ after }),
        buildMockV1TaskTriggerRow({
          definition_id: 'evening-digest',
          definition_hash: 'h2',
          after,
          trigger: '{"schedule":{"every":"day","at":"19:00","zone":"UTC","catchUp":"once"}}',
        }),
      ],
    }),
    { kind: 'done', value: null },
  );

  const report = await ctx.convertOnHost();
  const tasks = await ctx.readTasks();

  expect({
    applied: report.applied.map((item) => item.detail),
    unrepresentable: report.unrepresentable,
    tasks: tasks
      .map((task) => ({ name: task.name, nextAtMs: task.nextAtMs }))
      .toSorted((first, second) => String(first.name).localeCompare(String(second.name))),
  }).toStrictEqual({
    applied: [
      expect.toEndWith('no run fell due since'),
      expect.toEndWith('. Another v1 task has its name, so its own ends with a number in v2'),
    ],
    unrepresentable: [],
    tasks: [
      { name: 'Digest', nextAtMs: Date.parse('2026-03-02T07:30:00Z') },
      { name: 'Digest 2', nextAtMs: Date.parse('2026-03-02T19:00:00Z') },
    ],
  });
});

test('it carries a schedule whose v1 definition kept its context over as an ongoing task', async () => {
  const trigger = buildMockV1TaskTriggerRow({ after: Date.parse('2026-03-01T12:00:00Z') });

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest' })],
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"Sum up the mail.","context":"continuing"}',
        }),
      ],
      triggers: [trigger],
    }),
    { kind: 'done', value: null },
  );

  await ctx.convertOnHost();

  const tasks = await ctx.readTasks();
  const threads = await ctx.listTaskThreads();

  expect({
    tasks: tasks.map((task) => ({ taskID: String(task.taskID), isOngoing: task.isOngoing })),
    threads,
  }).toStrictEqual({
    tasks: [{ taskID: 'digest-1', isOngoing: true }],
    threads: ['tasks/digest-1'],
  });
});

test('it runs a quiet-time task no second time in the window v1 already handled', async () => {
  const window = '"window":{"from":"07:00","until":"10:00"},"idleMinutes":30,"zone":"owner"';

  const trigger = buildMockV1TaskTriggerRow({
    trigger: `{"schedule":{"every":"day",${window},"catchUp":"once"}}`,
    after: Date.parse('2026-03-02T07:00:00+11:00'),
  });

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [trigger],
    }),
    { kind: 'done', value: null },
  );

  await ctx.convertOnHost();

  await waitForQuiet();

  const atStart = await ctx.listTaskThreads();

  ctx.clock.advance(24 * 3_600_000);

  await waitForQuiet();

  const nextDay = await ctx.listTaskThreads();

  expect({ atStart: atStart.length, nextDay: nextDay.length }).toStrictEqual({
    atStart: 0,
    nextDay: 1,
  });
});

test('it converts a due one-off and a repeating task that each run once at start under their v1 task, and makes no task of a one-off that already ran', async () => {
  const binsAfterMs = Date.parse('2026-03-01T12:00:00+11:00');
  const meterAfterMs = Date.parse('2026-02-27T12:00:00+11:00');
  const dentistAfterMs = Date.parse('2026-02-20T09:00:00+11:00');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({ task_id: 'bins-1', definition_id: 'bins' }),
        buildMockV1TaskRow({ task_id: 'meter-1', definition_id: 'meter' }),
        buildMockV1TaskRow({ task_id: 'dentist-1', definition_id: 'dentist' }),
      ],
      versions: [
        buildMockV1VersionRow({
          definition_hash: 'h-bins',
          definition_id: 'bins',
          form: '{"name":"Bins","brief":"Check the bins went out."}',
        }),
        buildMockV1VersionRow({
          definition_hash: 'h-meter',
          definition_id: 'meter',
          form: '{"name":"Meter","brief":"Read the water meter."}',
        }),
        buildMockV1VersionRow({
          definition_hash: 'h-dentist',
          definition_id: 'dentist',
          form: '{"name":"Dentist","brief":"Confirm the appointment."}',
        }),
      ],
      triggers: [
        buildMockV1TaskTriggerRow({
          definition_id: 'bins',
          definition_hash: 'h-bins',
          trigger: '{"at":"2026-03-01T18:00:00+11:00"}',
          after: binsAfterMs,
        }),
        buildMockV1TaskTriggerRow({
          definition_id: 'meter',
          definition_hash: 'h-meter',
          trigger: '{"schedule":{"every":"day","at":"07:00","zone":"owner","catchUp":"once"}}',
          after: meterAfterMs,
        }),
        buildMockV1TaskTriggerRow({
          definition_id: 'dentist',
          definition_hash: 'h-dentist',
          trigger: '{"at":"2026-02-20T09:00:00+11:00"}',
          after: dentistAfterMs,
        }),
      ],
    }),
    { kind: 'done', value: null },
  );

  const report = await ctx.convertOnHost();

  await waitForQuiet();

  await waitFor(async () => {
    const running = await ctx.readTasks();

    expect(running.map((task) => task.state)).not.toContain('running');
  });

  const tasks = await ctx.readTasks();
  const threads = await ctx.listTaskThreads();

  expect({
    unrepresentable: report.unrepresentable.map((item) => item.what),
    tasks: tasks
      .map((task) => ({ taskID: String(task.taskID), state: task.state }))
      .toSorted((first, second) => first.taskID.localeCompare(second.taskID)),
    runs: threads.map((threadID) => threadID.split('/').slice(0, 2).join('/')).toSorted(),
  }).toStrictEqual({
    unrepresentable: ['v1 task dentist-1'],
    tasks: [
      { taskID: 'bins-1', state: 'done' },
      { taskID: 'meter-1', state: 'waiting' },
    ],
    runs: ['tasks/bins-1', 'tasks/meter-1'],
  });
});

test("it sets v1's hop limit as how many times in a row threads may wake each other, and lists it", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('tasks: { messaging: { hopLimit: 8 } }\n');

  const report = await ctx.convertOnHost();
  const wakeLimit = await ctx.readWakeLimit();

  expect({
    applied: report.applied,
    unrepresentable: report.unrepresentable,
    wakeLimit,
  }).toStrictEqual({
    applied: [
      {
        what: 'v1 setting tasks.messaging.hopLimit',
        detail: 'set to 8, how many times in a row the conversation and tasks may wake each other',
      },
    ],
    unrepresentable: [],
    wakeLimit: { times: 8, isDamaged: false },
  });
});

test("it sets v1's hop limit as the owner", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('tasks: { messaging: { hopLimit: 8 } }\n');

  await ctx.convert();

  expect(ctx.acts).toStrictEqual([
    { role: 'owner', operation: 'tasks.set-wake-limit', input: { times: 8 } },
  ]);
});

test('it reports a hop limit over what v2 takes, and leaves the default', async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('tasks: { messaging: { hopLimit: 5000 } }\n');

  const report = await ctx.convertOnHost();
  const wakeLimit = await ctx.readWakeLimit();

  expect({
    applied: report.applied,
    unrepresentable: report.unrepresentable,
    wakeLimit,
  }).toStrictEqual({
    applied: [],
    unrepresentable: [
      {
        what: 'v1 setting tasks.messaging.hopLimit',
        detail: expect.stringContaining("v2 doesn't take 5000, so it keeps its own default. "),
      },
    ],
    wakeLimit: { times: 20, isDamaged: false },
  });
});

test('it reports a hop limit v1 could not have read, and acts nothing', async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('tasks: { messaging: { hopLimit: lots } }\n');

  const report = await ctx.convert();

  expect({ acts: ctx.acts, unrepresentable: report.unrepresentable }).toStrictEqual({
    acts: [],
    unrepresentable: [
      {
        what: 'v1 setting tasks.messaging.hopLimit',
        detail: "it isn't a whole number above 0, so v2 keeps its own default",
      },
    ],
  });
});

test('it acts nothing for a v1 config that sets no task run limit and the default hop limit', async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config(
    [
      'models:',
      '  limits:',
      '    taskRun: { default: {}, max: {} }',
      'tasks: { messaging: { hopLimit: 20 } }',
      '',
    ].join('\n'),
  );

  const report = await ctx.convert();

  expect({
    acts: ctx.acts,
    applied: report.applied,
    unrepresentable: report.unrepresentable,
  }).toStrictEqual({
    acts: [],
    applied: [],
    unrepresentable: [],
  });
});

test("it lists v1's task settings as unrepresentable when the v1 config file isn't YAML, and acts nothing", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('models: [unclosed\n');

  const report = await ctx.convert();

  expect({ acts: ctx.acts, unrepresentable: report.unrepresentable }).toStrictEqual({
    acts: [],
    unrepresentable: [
      { what: 'v1 task settings', detail: "the v1 config file isn't YAML v1 could read" },
    ],
  });
});

test("it creates the task of a v1 schedule without the limits v1 set, and says once for the config and once for the task that they don't come over", async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest', state: 'waiting' }),
      ],
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"Sum up the mail.","report":"wake","limits":{"dollars":1}}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: null },
  );

  ctx.writeV1Config(
    [
      'models:',
      '  limits:',
      '    taskRun:',
      '      default: { turns: 40, dollars: 2 }',
      '      max: { turns: 100 }',
      '',
    ].join('\n'),
  );

  const report = await ctx.convertOnHost();
  const tasks = await ctx.readTasks();

  expect({
    applied: report.applied,
    unrepresentable: report.unrepresentable,
    tasks: tasks.map((task) => ({ name: task.name, state: task.state })),
  }).toStrictEqual({
    applied: [
      {
        what: 'v1 task schedule digest',
        detail: expect.toEndWith(
          '. Its v1 definition set what v2 leaves out: its own limits on a task run (dollars: 1), since a task in v2 has no limit on turns or dollars',
        ),
      },
    ],
    unrepresentable: [
      {
        what: 'v1 task run limits',
        detail:
          "the limits that v1's config set on the turns and dollars of a task run don't come over, because a task in v2 has no limit on turns or dollars",
      },
    ],
    tasks: [{ name: 'Digest', state: 'waiting' }],
  });
});

test('it lists a v1 schedule whose name is longer than a v2 task takes as unrepresentable, and acts nothing for it', async () => {
  const form = JSON.stringify({ name: 'n'.repeat(121), brief: 'Sum up the mail.' });

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { kind: 'done', value: { taskID: 'task-1' } },
  );

  const report = await ctx.convert();

  expect({ unrepresentable: report.unrepresentable, acts: ctx.acts }).toStrictEqual({
    unrepresentable: [
      {
        what: 'v1 task schedule digest',
        detail: 'its name is 121 characters, over the 120 a v2 task takes',
      },
    ],
    acts: [],
  });
});

test('it leaves out the persona and memory a v1 task ran without, and lists the settings v2 has no match for', async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Tides","brief":"Read the gauge.","persona":"none","model":"egret","report":"none"}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'asked', questionShortID: 'q1ab' },
  );

  const asked = await ctx.convert();
  const created = await ctx.convertOnHost();

  const dropped =
    '. Its v1 definition set what v2 leaves out: the model egret, so it runs on the usual one until you pick another on its page';

  expect({
    inputs: ctx.acts.map((act) => act.input),
    pending: asked.pending,
    applied: created.applied,
  }).toStrictEqual({
    inputs: [expect.objectContaining({ context: { persona: false, memory: false } })],
    pending: [
      {
        what: 'v1 task schedule digest',
        detail: expect.toEndWith(`2026-03-01T12:00Z runs${dropped}`),
      },
    ],
    applied: [
      {
        what: 'v1 task schedule digest',
        detail: expect.toEndWith(`no run fell due since${dropped}`),
      },
    ],
  });
});

test('it imports disjoint Google account lists as one waiting task without a warning', async () => {
  const form = JSON.stringify({
    name: 'Digest',
    brief: 'Sum up the mail.',
    tools: ['gmail.search', 'gmail.send'],
    connections: { 'gmail.search': ['k7'], 'gmail.send': ['m2'] },
  });

  const source = buildMockV1TaskSource({
    connections: [
      { short_id: 'k7', connection_id: 'conn-work' },
      { short_id: 'm2', connection_id: 'conn-home' },
    ],
    versions: [buildMockV1VersionRow({ form })],
    triggers: [buildMockV1TaskTriggerRow({ after: Date.parse('2026-03-01T12:00:00Z') })],
  });

  const ctx = await setupTest(source, { kind: 'done', value: {} });
  const report = await ctx.convertOnHost();
  const listed = await ctx.readTasks();
  const tasks = await Promise.all(listed.map((task) => ctx.readTask(task.taskID)));

  expect({
    report,
    tasks: tasks.map((task) => ({
      state: task.state,
      actions: task.actions,
      accounts: task.accounts.toSorted(),
    })),
  }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'v1 task schedule digest',
          detail:
            'created as a task, counting from 2026-03-01T12:00Z, when v1 last handled it; no run fell due since',
        },
      ],
      pending: [],
      unrepresentable: [],
      accounted: {
        trigger_definitions: {
          kind: 'rows',
          imported: 1,
          skipped: 0,
          pending: 0,
          unrepresentable: 0,
        },
      },
    },
    tasks: [
      {
        state: 'waiting',
        actions: ['google.mail-search', 'google.mail-send'],
        accounts: ['wren@home.example', 'wren@work.example'],
      },
    ],
  });
});

test('it brings a task over paused when one of its accounts is off, so it starts nothing at its next time', async () => {
  const form = JSON.stringify({
    name: 'Digest',
    brief: 'Sum up the mail.',
    connections: { 'notes.list': ['k7', 'q4'] },
  });

  const trigger = buildMockV1TaskTriggerRow({
    trigger: '{"schedule":{"every":"day","at":"20:00","zone":"UTC","catchUp":"once"}}',
    after: Date.parse('2026-03-01T20:30:00Z'),
  });

  const source = buildMockV1TaskSource({
    connections: [
      { short_id: 'k7', connection_id: 'conn-work' },
      { short_id: 'q4', connection_id: 'conn-off' },
    ],
    versions: [buildMockV1VersionRow({ form })],
    triggers: [trigger],
  });

  const ctx = await setupTest(source, { kind: 'done', value: {} });
  const report = await ctx.convertOnHost();

  ctx.clock.advance(2 * 86_400_000);

  await waitFor(async () => {
    const [task] = await ctx.readTasks();

    return Number(task?.nextAtMs) > ctx.clock.now();
  });

  const [task] = await ctx.readTasks();

  expect({
    applied: report.applied,
    state: task?.state,
    threads: await ctx.listTaskThreads(),
  }).toStrictEqual({
    applied: [
      {
        what: 'v1 task schedule digest',
        detail:
          "created as a task and paused, because v2 can't hold it to the account q4, which didn't come over or is turned off. Check on its page what it may do, then resume it there",
      },
    ],
    state: 'paused',
    threads: [],
  });
});

test('it refuses the import when a task that has to arrive paused could still start', async () => {
  const form = JSON.stringify({
    name: 'Digest',
    brief: 'Sum up the mail.',
    connections: { 'notes.list': ['k7'] },
  });

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow({ after: 0 })],
    }),
    { kind: 'asked', questionShortID: 'q1ab' },
  );

  const report = await ctx.convert();

  // The stand-in answers every act as asked, so no card is found and the import must not go on.
  expect({ pending: report.pending, refusals: report.refusals }).toStrictEqual({
    pending: [],
    refusals: [{ code: 'task-not-paused', detail: expect.stringContaining("couldn't pause it") }],
  });
});
