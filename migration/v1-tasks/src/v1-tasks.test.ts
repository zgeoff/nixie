import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_SUBJECTS } from '@heynixie/agent';
import type { JsonObject, JsonValue } from '@heynixie/events';
import { createDeferred } from '@heynixie/kernel';
import type { UntypedCapability } from '@heynixie/kernel';
import { createTestIDs, startTestHost } from '@heynixie/kernel/test-utils';
import { tasks } from '@heynixie/tasks';
import type { CarriedJob, MakeCapability, TranscriptEraser } from '@heynixie/tasks';
import { buildBenchFeature } from '@heynixie/tasks/test-utils';
import type {
  ConversionReport,
  ConversionResult,
  ConversionSession,
  StagedStore,
} from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './test-utils/build-mock-v1-version-row';
import { seedV1TaskSource } from './test-utils/seed-v1-task-source';
import type { V1TaskSource } from './types';
import { v1Tasks } from './v1-tasks';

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

  // v1's config file, which sets no task run limit until a test writes one.
  writeFileSync(v1ConfigFile, 'models: {}\n');

  const seeded = seedV1TaskSource(data, nowMs);

  onTestFinished(() => {
    seeded.close();
  });

  const owner = { id: 'owner', label: 'Owner' };
  const bench = buildBenchFeature();
  const carried: { job: CarriedJob | null } = { job: null };
  const makeCapability = createDeferred<MakeCapability>();
  const runtime = createDeferred<TranscriptEraser>();

  runtime.resolve({ eraseTranscript: bench.eraseTranscript });

  // The conversion build's tasks feature, which takes the job the importer carries over.
  const delegating = tasks({
    makeCapability,
    runtime,
    ids: createTestIDs(),
    deliver: (wired, item) => bench.receive(wired, bench.reply, item),
    taskTools: [{ name: 'notes_list', operation: 'notes.list' }],
    timers: bench.timers,
    readZone: () => 'Australia/Sydney',
    readCarriedJob: () => carried.job,
    readLastOwnerMessageAtMs: () => Promise.resolve(null),
    priceAnswer: () => Promise.resolve(null),
    hasPrices: () => Promise.resolve(false),
  });

  const testHost = await startTestHost({
    features: [delegating.feature, bench.feature],
    coreSubjects: [AGENT_SUBJECTS],
    policy: () => Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } }),
    startMs: nowMs,
  });

  const names = new Set([
    ...Object.keys(delegating.feature.operations),
    ...Object.keys(bench.feature.operations),
  ]);

  const isInstalled = (
    name: string,
  ): name is keyof typeof delegating.feature.operations | keyof typeof bench.feature.operations =>
    names.has(name);

  makeCapability.resolve((reach, cause): UntypedCapability =>
    testHost.host.capability(
      owner,
      reach.filter((name) => isInstalled(name)),
      { cause },
    ),
  );

  const ownerCapability = testHost.host.capabilityAllExcept(owner, ['tasks.send']);
  const acts: Act[] = [];

  // The importer's own tests answer each act as told, so each outcome is reached directly.
  const session: ConversionSession = {
    act: (role, operation, input) => {
      acts.push({ role, operation, input });

      return Promise.resolve(answer);
    },
  };

  // The conversion window on the staged tasks feature, as the conversion build runs it.
  const hostSession: ConversionSession = {
    act: async (_role, operation, input) => {
      const result = await ownerCapability.actUnchecked(operation, input);

      return result.kind === 'done'
        ? { kind: 'done', value: result.value }
        : { kind: 'refused', detail: JSON.stringify(result) };
    },
  };

  const handedJobs: ReadonlyMap<string, string>[] = [];
  const carriedJobs: (CarriedJob | null)[] = [];

  const importer = v1Tasks({
    taskTools: ['notes_list'],
    ownerZone: 'Australia/Sydney',
    toolRenames: {},
    onJobs: (jobIDs) => {
      handedJobs.push(jobIDs);
    },
    carryJob: (job) => {
      carriedJobs.push(job);

      carried.job = job;
    },
    readNowMs: () => nowMs,
    v1ConfigFile,
  });

  // The tasks run writes nothing, so a staged store that it touches fails the test.
  const untouched: StagedStore = {
    write: () => Promise.reject(new Error('the tasks run wrote to the staged store')),
    read: () => Promise.reject(new Error('the tasks run read the staged store')),
    eventIDOf: () => '',
    actors: { ownerID: 'owner', assistantID: 'assistant', systemID: 'system' },
  };

  const readTimers = () => testHost.read(bench.feature, (tx) => bench.readTimers(tx));

  const isJsonValue = (value: unknown): value is JsonValue =>
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    (Array.isArray(value) && value.every((item: unknown) => isJsonValue(item))) ||
    isJsonObject(value);

  const isJsonObject = (value: unknown): value is JsonObject =>
    isRecord(value) && Object.values(value).every((item) => isJsonValue(item));

  // A timer's stored payload, which the bench writes as a JSON object.
  const parsePayload = (text: string): JsonObject => {
    const parsed: unknown = JSON.parse(text);

    invariant(isJsonObject(parsed), 'a timer payload is a JSON object');

    return parsed;
  };

  return {
    source: seeded.source,
    acts,
    handedJobs,
    carriedJobs,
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
    parseSchedule: (input: unknown) =>
      delegating.feature.operations['tasks.schedule'].input.safeParse(input).success,

    // Fires each armed timer that is due, as the scheduler does when nixie starts.
    fireDueTimers: async () => {
      const timers = await readTimers();

      const due = timers.filter((timer) => timer.state === 'set' && timer.due_at_ms <= nowMs);

      for (const timer of due) {
        await testHost.write(bench.feature, async (tx) => {
          await bench.markFired(tx.wired, timer.key);

          return delegating.onDue(tx.wired, {
            key: timer.key,
            topic: timer.topic,
            dueAtMs: timer.due_at_ms,
            attempt: 1,
            payload: parsePayload(timer.payload_json),
          });
        });
      }
    },
    readJobs: async () => {
      const result = await ownerCapability.act('tasks.jobs', { include: 'all' });

      invariant(result.kind === 'done', 'the owner lists jobs');

      return result.value.jobs;
    },
    listThreads: () => testHost.write(bench.feature, (tx) => delegating.pool.list(tx.wired)),
    writeV1Config: (text: string) => {
      writeFileSync(v1ConfigFile, text);
    },
    readLimits: async () => {
      const result = await ownerCapability.act('tasks.limits', {});

      invariant(result.kind === 'done', 'the owner reads the limits');

      return result.value.limits;
    },
  };
}

test('it schedules an armed v1 schedule through tasks.schedule as its definer, with an input the operation takes', async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest', state: 'waiting' }),
      ],
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  const report = await ctx.convert();

  expect({
    report,
    acts: ctx.acts.map((act) => ({ role: act.role, operation: act.operation })),
    isAccepted: ctx.acts.map((act) => ctx.parseSchedule(act.input)),
    handedJobs: ctx.handedJobs,
    carriedJobs: ctx.carriedJobs,
  }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'v1 task schedule digest',
          detail:
            'scheduled as a job, counting from 2026-03-01T12:00Z, when v1 last handled it; no run fell due since',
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
    acts: [{ role: 'owner', operation: 'tasks.schedule' }],
    isAccepted: [true],
    handedJobs: [new Map([['digest', 'job-1']])],
    carriedJobs: [{ afterMs: Date.parse('2026-03-01T12:00:00Z'), taskID: 'digest-1' }, null],
  });
});

test('it lists a schedule the policy asks about as pending, with no catch-up, and its newest v1 task as kept by no job', async () => {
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

  expect({ report, handedJobs: ctx.handedJobs }).toStrictEqual({
    report: {
      applied: [],
      pending: [
        {
          what: 'v1 task schedule digest',
          detail:
            'waits for the owner as question q1ab; once approved, its job counts its slots from then, so no run that fell due since v1 last handled it at 2026-03-01T12:00Z runs',
        },
      ],
      unrepresentable: [
        {
          what: 'v1 task digest-1',
          detail:
            "its schedule digest didn't convert to a job, so any of its files stay under tasks/digest-1 with no task to reach them, and its history stays in imported history",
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
    handedJobs: [new Map()],
  });
});

test('it tells, for a converted job, how many runs fell due since v1 last handled it and that it runs once', async () => {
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
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  const report = await ctx.convert();

  expect(report.applied).toStrictEqual([
    {
      what: 'v1 task schedule digest',
      detail:
        'scheduled as a job, counting from 2026-02-26T12:00Z, when v1 last handled it; 4 runs fell due since, and the job runs once for the newest when nixie starts',
    },
  ]);
});

test.each([
  [
    'runs once the conversation is quiet, when its hours are still open',
    '{"schedule":{"every":"day","window":{"from":"20:00","until":"23:00"},"idleMinutes":30,"zone":"UTC","catchUp":"once"}}',
    '1 run fell due since, and the job runs once for the newest when nixie starts, once the conversation has been quiet for 30 minutes, unless its hours end first',
  ],
  [
    'runs nothing, when its hours have ended',
    '{"schedule":{"every":"day","window":{"from":"09:00","until":"17:00"},"idleMinutes":30,"zone":"UTC","catchUp":"once"}}',
    '1 run fell due since, and none runs, because the hours of the newest ended before it could run',
  ],
])('it tells that a converted quiet-time job %s', async (_case, trigger, fell) => {
  const afterMs = Date.parse('2026-03-01T08:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ trigger, after: afterMs })],
    }),
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  const report = await ctx.convert();

  expect(report.applied).toStrictEqual([
    {
      what: 'v1 task schedule digest',
      detail: `scheduled as a job, counting from 2026-03-01T08:00Z, when v1 last handled it; ${fell}`,
    },
  ]);
});

test('it lists the newest v1 task of a one-time schedule that already ran as kept by no job', async () => {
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
    { kind: 'done', value: { jobID: 'job-1' } },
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
            'its one-time schedule digest already ran and becomes no job, so any of its files stay under tasks/dentist-1 with no task to reach them, and its history stays in imported history',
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
    { kind: 'done', value: { jobID: 'job-1' } },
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

test('it schedules a v1 window that waits for a quiet conversation as a job with hours and idleMinutes, which tasks.schedule accepts', async () => {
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
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  await ctx.convert();

  expect({
    inputs: ctx.acts.map((act) => act.input),
    isAccepted: ctx.acts.map((act) => ctx.parseSchedule(act.input)),
  }).toStrictEqual({
    inputs: [
      expect.objectContaining({
        schedule: {
          repeat: { frequency: 'daily', at: ['09:00'] },
          hours: { from: '09:00', until: '17:00' },
          idleMinutes: 30,
          zone: 'owner',
          catchUp: 'once',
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
    onJobs: () => {},
    carryJob: () => {},
    readNowMs: () => 0,
    v1ConfigFile: null,
  });

  const refusals = await importer.check({ ...ctx.source, all: () => [{ wrong: 1 }] });

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('task_id') },
  ]);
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
    { kind: 'done', value: { jobID: 'job-1' } },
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

test('it schedules a v1 schedule with no tools as a job with none, never every task tool', async () => {
  const afterMs = Date.parse('2026-02-27T07:30:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  await ctx.convert();

  expect(ctx.acts.map((act) => act.input)).toStrictEqual([
    {
      name: 'Digest',
      brief: 'Sum up the mail.',
      tools: [],
      schedule: { repeat: { frequency: 'daily', at: ['07:30'] }, zone: 'UTC', catchUp: 'once' },
    },
  ]);
});

test('it lists a schedule that tasks.schedule merges into an earlier job as unrepresentable, and hands no job for it', async () => {
  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow()],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { kind: 'done', value: { jobID: 'job-1', isRepeat: true } },
  );

  const report = await ctx.convert();

  expect({ report, handedJobs: ctx.handedJobs }).toStrictEqual({
    report: {
      applied: [],
      pending: [],
      unrepresentable: [
        {
          what: 'v1 task schedule digest',
          detail: 'another v1 schedule with the same name and brief already converted to a job',
        },
      ],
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
    handedJobs: [new Map()],
  });
});

test('it converts a due one-off and a repeating job that each run once at start on their v1 task, and makes no job of a one-off that already ran', async () => {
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

  await ctx.fireDueTimers();

  const jobs = await ctx.readJobs();
  const threads = await ctx.listThreads();

  expect({
    unrepresentable: report.unrepresentable.map((item) => item.what),
    jobs: jobs
      .map((job) => ({ taskID: String(job.taskID), state: job.state, fires: job.fires }))
      .toSorted((first, second) => first.taskID.localeCompare(second.taskID)),
    threads: threads.map((thread) => thread.threadID).toSorted(),
  }).toStrictEqual({
    unrepresentable: ['v1 task dentist-1'],
    jobs: [
      { taskID: 'bins-1', state: 'spent', fires: 1 },
      { taskID: 'meter-1', state: 'scheduled', fires: 1 },
    ],
    threads: ['tasks/bins-1', 'tasks/meter-1'],
  });
});

test("it sets v1's task run limits as the owner through tasks.set-limits, and lists each meter v1 set", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config(
    [
      'models:',
      '  limits:',
      '    taskRun:',
      '      default: { turns: 40 }',
      '      max: { turns: 100, dollars: 5 }',
      '',
    ].join('\n'),
  );

  const report = await ctx.convertOnHost();

  expect(report.applied).toStrictEqual([
    { what: 'v1 task run limit default.turns', detail: 'set to 40' },
    { what: 'v1 task run limit max.turns', detail: 'set to 100' },
    { what: 'v1 task run limit max.dollars', detail: 'set to 5' },
  ]);

  const limits = await ctx.readLimits();

  expect(limits).toStrictEqual({
    default: { turns: 40, dollars: null },
    max: { turns: 100, dollars: 5 },
  });
});

test("it lists v1's task run limits as unrepresentable when tasks.set-limits refuses them, and sets none", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config(
    [
      'models:',
      '  limits:',
      '    taskRun:',
      '      default: { turns: 200 }',
      '      max: { turns: 100 }',
      '',
    ].join('\n'),
  );

  const report = await ctx.convertOnHost();

  expect({ applied: report.applied, unrepresentable: report.unrepresentable }).toStrictEqual({
    applied: [],
    unrepresentable: [{ what: 'v1 task run limits', detail: expect.stringContaining('over-max') }],
  });

  const limits = await ctx.readLimits();

  expect(limits).toStrictEqual({
    default: { turns: null, dollars: null },
    max: { turns: null, dollars: null },
  });
});

test('it acts nothing for a v1 config that sets no task run limit', async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config(
    ['models:', '  limits:', '    taskRun: { default: {}, max: {} }', ''].join('\n'),
  );

  const report = await ctx.convertOnHost();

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

test("it lists v1's task run limits as unrepresentable when the v1 config file isn't YAML, and acts nothing", async () => {
  const ctx = await setupTest(buildMockV1TaskSource(), { kind: 'done', value: null });

  ctx.writeV1Config('models: [unclosed\n');

  const report = await ctx.convert();

  expect({ acts: ctx.acts, unrepresentable: report.unrepresentable }).toStrictEqual({
    acts: [],
    unrepresentable: [
      { what: 'v1 task run limits', detail: "the v1 config file isn't YAML v1 could read" },
    ],
  });
});

test("it keeps v1's dollar limits and an armed schedule's job while the task model has no prices", async () => {
  const afterMs = Date.parse('2026-03-01T12:00:00Z');

  const ctx = await setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({ task_id: 'digest-1', definition_id: 'digest', state: 'waiting' }),
      ],
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"Sum up the mail.","limits":{"dollars":1}}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow({ after: afterMs })],
    }),
    { kind: 'done', value: null },
  );

  ctx.writeV1Config(
    ['models:', '  limits:', '    taskRun:', '      default: { turns: 40, dollars: 2 }', ''].join(
      '\n',
    ),
  );

  const report = await ctx.convertOnHost();
  const limits = await ctx.readLimits();
  const jobs = await ctx.readJobs();

  expect({
    unrepresentable: report.unrepresentable,
    limits,
    jobs: jobs.map((job) => ({ name: job.name, state: job.state })),
  }).toStrictEqual({
    unrepresentable: [],
    limits: { default: { turns: 40, dollars: 2 }, max: { turns: null, dollars: null } },
    jobs: [{ name: 'Digest', state: 'scheduled' }],
  });
});

test('it lists a v1 schedule whose name is longer than a v2 job takes as unrepresentable, and acts nothing for it', async () => {
  const form = JSON.stringify({ name: 'n'.repeat(121), brief: 'Sum up the mail.' });

  const ctx = await setupTest(
    buildMockV1TaskSource({
      versions: [buildMockV1VersionRow({ form })],
      triggers: [buildMockV1TaskTriggerRow()],
    }),
    { kind: 'done', value: { jobID: 'job-1' } },
  );

  const report = await ctx.convert();

  expect({ unrepresentable: report.unrepresentable, acts: ctx.acts }).toStrictEqual({
    unrepresentable: [
      {
        what: 'v1 task schedule digest',
        detail: 'its name is 121 characters, over the 120 a v2 job takes',
      },
    ],
    acts: [],
  });
});
