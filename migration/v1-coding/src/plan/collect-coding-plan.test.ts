import { expect, test } from 'bun:test';
import { buildMockV1CodingRecord } from '../test-utils/build-mock-v1-coding-record.ts';
import { buildMockV1CodingSource } from '../test-utils/build-mock-v1-coding-source.ts';
import { collectCodingPlan } from './collect-coding-plan.ts';

test('it plans an open joined session as found and bound, from the place its join took', () => {
  const plan = collectCodingPlan(buildMockV1CodingSource());

  expect(plan).toStrictEqual({
    sessions: [
      {
        adapter: 'yard',
        externalID: 'gate',
        shortID: null,
        isOpen: true,
        events: [
          {
            type: 'event',
            kind: 'coding.found',
            atMs: 11_000,
            by: 'assistant',
            clear: { externalID: 'gate', target: 'unknown', state: 'running' },
            payload: { name: 'Fix the gate' },
          },
          {
            type: 'event',
            kind: 'coding.bound',
            atMs: 11_000,
            by: 'system',
            clear: {
              externalID: 'gate',
              how: 'joined',
              state: 'running',
              target: 'unknown',
              threadID: 'conversation',
              watched: ['ended'],
              cursor: '3',
            },
            payload: { name: 'Fix the gate', brief: '' },
          },
        ],
        sequences: [10],
      },
    ],
    refusals: [],
    imported: { bindings: 1, names: 0 },
    excluded: [],
  });
});

test.each([
  {
    case: 'a joined session that v1 let go',
    binding: { unboundAtMs: 12_000, taskState: 'stopped' },
    leaves: ['coding.let-go'],
  },
  {
    case: 'a joined session whose task you closed',
    binding: { unboundAtMs: 12_000, taskState: 'closed' },
    leaves: ['coding.let-go', 'coding.closed'],
  },
  {
    case: 'a started session that v1 stopped',
    binding: {
      origin: 'started' as const,
      unboundAtMs: 12_000,
      taskState: 'stopped',
      wasStopped: true,
    },
    leaves: ['coding.happened', 'coding.ended'],
  },
  {
    case: 'a started session whose stop never reached the service',
    binding: { origin: 'started' as const, unboundAtMs: 12_000, taskState: 'stopped' },
    leaves: ['coding.let-go'],
  },
  {
    case: 'a started session whose task you closed',
    binding: { origin: 'started' as const, unboundAtMs: 12_000, taskState: 'closed' },
    leaves: ['coding.happened', 'coding.ended', 'coding.closed'],
  },
  {
    case: 'a session whose task failed before v1 let it go',
    binding: { taskState: 'failed' },
    leaves: ['coding.let-go'],
  },
])('it brings in $case as over', (entry) => {
  const plan = collectCodingPlan(buildMockV1CodingSource(entry.binding));
  const [session] = plan.sessions;

  expect({
    isOpen: session?.isOpen,
    kinds: session?.events.map((event) => (event.type === 'told' ? 'told' : event.kind)),
  }).toStrictEqual({
    isOpen: false,
    kinds: ['coding.found', 'coding.bound', ...entry.leaves],
  });
});

test('it gives an ended session its last reply, already told', () => {
  const plan = collectCodingPlan(
    buildMockV1CodingSource({ taskState: 'done' }, [
      buildMockV1CodingRecord({
        sequence: 12,
        kind: 'trigger.task_input',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-1',
          occurredAt: '1970-01-01T00:00:11.500Z',
          wake: true,
          facts: { kind: 'state', state: 'ended', wakeOnEnd: false },
        },
        fields: { event: { kind: 'state', state: 'ended', question: null } },
      }),
      buildMockV1CodingRecord({
        sequence: 13,
        kind: 'task.run_report_requested',
        payload: { outside: true },
        fields: { summary: 'The gate closes now.' },
      }),
    ]),
  );

  expect(plan.sessions[0]?.events.slice(2)).toStrictEqual([
    {
      type: 'event',
      kind: 'coding.happened',
      atMs: 12_000,
      by: 'system',
      clear: {
        what: 'ended',
        atMs: 11_500,
        eventKey: 'old-1',
        messageRef: null,
        hasQuestion: false,
        isHeard: true,
        wakes: false,
      },
      payload: { text: 'The gate closes now.' },
    },
    { type: 'told', atMs: 12_000, messageRef: null, threadID: 'conversation' },
    {
      type: 'event',
      kind: 'coding.ended',
      atMs: 12_000,
      by: 'system',
      clear: { reason: 'ended' },
      payload: {},
    },
  ]);
});

test('it marks an event that a stopped task never read as told to nobody', () => {
  const plan = collectCodingPlan(
    buildMockV1CodingSource({ taskState: 'stopped', readCursor: 11 }, [
      buildMockV1CodingRecord({
        sequence: 12,
        kind: 'trigger.task_input',
        payload: {
          source: 'coding:yard',
          dedupeKey: 'old-1',
          occurredAt: '1970-01-01T00:00:12.000Z',
          wake: true,
          facts: { kind: 'note', label: 'blocked' },
        },
      }),
    ]),
  );

  expect(plan.sessions[0]?.events[3]).toStrictEqual({
    type: 'told',
    atMs: 12_000,
    messageRef: null,
    threadID: null,
  });
});

test('it keeps the events that v1 watched for as they changed', () => {
  const plan = collectCodingPlan(
    buildMockV1CodingSource({}, [
      buildMockV1CodingRecord({
        sequence: 12,
        kind: 'coding.wake_set',
        payload: { wake: ['blocked', 'gone'] },
      }),
    ]),
  );

  expect(plan.sessions[0]?.events[2]).toStrictEqual({
    type: 'event',
    kind: 'coding.watch-set',
    atMs: 12_000,
    by: 'assistant',
    clear: { watched: ['blocked', 'gone'] },
    payload: {},
  });
});

test('it brings in once a session that two tasks worked with one after the other', () => {
  const first = buildMockV1CodingSource({ unboundAtMs: 12_000, taskState: 'stopped' });
  const [older] = first.bindings;

  const plan = collectCodingPlan({
    ...first,
    names: [{ shortID: 's2gate', adapter: 'yard', sessionID: 'gate' }],
    bindings: [
      ...first.bindings,
      ...(older === undefined
        ? []
        : [{ ...older, taskID: 'task-latch', unboundAtMs: null, taskState: 'waiting' }]),
    ],
    records: [
      ...first.records,
      buildMockV1CodingRecord({
        sequence: 20,
        kind: 'coding.session_bound',
        thread: 'task-latch',
        payload: { actionID: null, wake: [], state: 'idle' },
      }),
    ],
  });

  expect(
    plan.sessions.map((session) => ({
      shortID: session.shortID,
      isOpen: session.isOpen,
      kinds: session.events.map((event) => (event.type === 'told' ? 'told' : event.kind)),
    })),
  ).toStrictEqual([
    {
      shortID: 's2gate',
      isOpen: true,
      kinds: ['coding.found', 'coding.bound', 'coding.let-go', 'coding.bound'],
    },
  ]);
});

test('it keeps an open session followed when v1 no longer holds its words', () => {
  const plan = collectCodingPlan({
    ...buildMockV1CodingSource(),
    records: [
      buildMockV1CodingRecord({ sequence: 10, kind: 'task.created' }),
      buildMockV1CodingRecord({
        sequence: 11,
        kind: 'coding.session_bound',
        payload: { actionID: null, wake: ['ended'], state: 'running' },
      }),
    ],
  });

  expect(plan.sessions[0]).toMatchObject({
    isOpen: true,
    events: [{ kind: 'coding.found' }, { payload: { name: 'a session with no name', brief: '' } }],
  });
});

test('it names the calls that hold a copy of the words, with their results and cards, and no other', () => {
  const plan = collectCodingPlan(
    buildMockV1CodingSource({}, [
      buildMockV1CodingRecord({
        sequence: 12,
        kind: 'tool_called',
        thread: 'conversation',
        payload: { callID: 'call-1' },
        fields: { input: { task: 'task-gate' } },
      }),
      buildMockV1CodingRecord({
        sequence: 13,
        kind: 'tool_result',
        thread: 'conversation',
        payload: { callID: 'call-1' },
        isSealed: true,
      }),
      buildMockV1CodingRecord({
        sequence: 14,
        kind: 'tool_called',
        thread: 'conversation',
        payload: { callID: 'call-2' },
        fields: { input: { task: 'task-shed' } },
      }),
      buildMockV1CodingRecord({
        sequence: 15,
        kind: 'tool_result',
        thread: 'conversation',
        payload: { callID: 'call-2' },
        isSealed: true,
      }),
      buildMockV1CodingRecord({
        sequence: 16,
        kind: 'policy.action_proposed',
        thread: 'conversation',
        payload: { callSequence: 12 },
        isSealed: true,
      }),
    ]),
  );

  expect(plan.sessions[0]?.sequences).toStrictEqual([10, 12, 13, 16]);
});

test('it refuses a session that v1 has no record of', () => {
  const plan = collectCodingPlan({ ...buildMockV1CodingSource(), records: [] });

  expect(plan).toMatchObject({
    sessions: [],
    refusals: [{ code: 'coding-record-missing', detail: expect.stringContaining('task-gate') }],
  });
});

test('it refuses one session that two open tasks work with', () => {
  const source = buildMockV1CodingSource();

  const plan = collectCodingPlan({
    ...source,
    bindings: source.bindings.flatMap((binding) => [binding, { ...binding, taskID: 'task-latch' }]),
    records: [
      ...source.records,
      buildMockV1CodingRecord({
        sequence: 20,
        kind: 'coding.session_bound',
        thread: 'task-latch',
        payload: { actionID: null, wake: [], state: 'idle' },
      }),
    ],
  });

  expect(plan).toMatchObject({
    sessions: [],
    refusals: [{ code: 'coding-session-twice', detail: expect.stringContaining('task-latch') }],
  });
});
