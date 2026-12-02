import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '../test-utils/build-mock-log-record';
import { buildActivity } from './build-activity';

test('it gives a worker run one line in the step of its call, and leaves its tool calls out of the step', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'k3vq8m2xpa' },
  });

  const call = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    thread: 'k3vq8m2xpa',
    toolCall: {
      callID: 'call-1',
      input: { question: 'Which seeds came?' },
      runID: 'step-run',
      tool: 'worker.run',
    },
  });

  const workerStarted = buildMockLogRecord({
    kind: 'worker.run_started',
    sequence: 3,
    worker: {
      phase: 'started',
      workerRunID: 'w1',
      shortID: 'w7k2m9qa4x',
      callID: 'call-1',
      model: 'test-model',
      tools: ['web.fetch'],
      limits: { minutes: 5, turns: 8, tokens: 100_000, dollars: 0.5 },
      isTaskLimit: false,
    },
  });

  const sourceCall = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 4,
    toolCall: {
      callID: 'call-2',
      input: { url: 'https://seeds.test/list' },
      runID: 'w1',
      tool: 'web.fetch',
    },
  });

  const sourceResult = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 5,
    toolCall: {
      callID: 'call-2',
      content: { result: { status: 200 } },
      outcome: 'result',
      runID: 'w1',
    },
  });

  const turn = buildMockLogRecord({
    kind: 'worker.turn_ended',
    sequence: 6,
    thread: 'k3vq8m2xpa',
    worker: {
      phase: 'turn',
      workerRunID: 'w1',
      callID: 'call-1',
      turn: 1,
      tokens: 120,
      dollars: 0.01,
      text: 'The peas came.',
    },
  });

  const items = buildActivity([started, call, workerStarted, sourceCall, sourceResult, turn]);
  const step = items.find((item) => item.kind === 'step');

  expect({
    calls: step?.calls.map((candidate) => candidate.callID),
    workers: step?.workers?.map((worker) => [
      worker.workerRunID,
      worker.shortID,
      worker.call.callID,
      worker.calls.map((source) => source.callID),
      worker.turns.map((candidate) => candidate.text),
    ]),
  }).toStrictEqual({
    calls: ['call-1'],
    workers: [['w1', 'w7k2m9qa4x', 'call-1', ['call-2'], ['The peas came.']]],
  });
});

test('it gives each worker run of a step its own line', () => {
  const records = ['call-1', 'call-2'].flatMap((callID, index) => [
    buildMockLogRecord({
      kind: 'tool_called',
      sequence: 10 + index * 3,
      toolCall: { callID, input: { question: 'Q' }, tool: 'worker.run' },
    }),
    buildMockLogRecord({
      kind: 'worker.run_started',
      sequence: 11 + index * 3,
      worker: {
        phase: 'started',
        workerRunID: `w${index}`,
        shortID: `short${index}`,
        callID,
        model: 'test-model',
        tools: [],
        limits: { minutes: 5, turns: 8, tokens: 100_000, dollars: 0.5 },
        isTaskLimit: false,
      },
    }),
    buildMockLogRecord({
      kind: 'worker.run_ended',
      sequence: 12 + index * 3,
      worker: {
        phase: 'ended',
        workerRunID: `w${index}`,
        callID,
        outcome: 'answered',
        used: { minutes: 1, turns: 1, tokens: 10, dollars: 0.01 },
      },
    }),
  ]);

  const step = buildActivity([
    buildMockLogRecord({ kind: 'task.step_started', sequence: 1 }),
    ...records,
  ]).find((item) => item.kind === 'step');

  expect(step?.workers?.map((worker) => worker.end?.outcome)).toStrictEqual([
    'answered',
    'answered',
  ]);
});

test('it keeps a worker record on the step by its kind when its worker.run call is not on the page', () => {
  const step = buildActivity([
    buildMockLogRecord({ kind: 'task.step_started', sequence: 1 }),
    buildMockLogRecord({
      kind: 'worker.turn_ended',
      sequence: 2,
      worker: {
        phase: 'turn',
        workerRunID: 'w1',
        callID: 'call-gone',
        turn: 1,
        tokens: 5,
        dollars: 0,
      },
    }),
  ]).find((item) => item.kind === 'step');

  expect(step?.workers).toBeUndefined();

  expect(step?.records.map((record) => record.kind)).toStrictEqual([
    'task.step_started',
    'worker.turn_ended',
  ]);
});

test('it marks a call whose input the server cut, with the record that holds it', () => {
  const step = buildActivity([
    buildMockLogRecord({ kind: 'task.step_started', sequence: 1 }),
    buildMockLogRecord({
      clipped: [{ field: 'toolCall.input', path: ['body'], bytes: 9000 }],
      kind: 'tool_called',
      sequence: 2,
      thread: 'k3vq8m2xpa',
      toolCall: { callID: 'call-1', input: { body: 'cut' }, tool: 'task.message' },
    }),
  ]).find((item) => item.kind === 'step');

  expect(step?.calls).toStrictEqual([
    {
      called: { sequence: 2, thread: 'k3vq8m2xpa' },
      callID: 'call-1',
      input: { body: 'cut' },
      isInputCut: true,
      tool: 'task.message',
    },
  ]);
});

test('it keeps each message on its own and folds a step into one group', () => {
  const question = buildMockLogRecord({
    kind: 'owner_message',
    message: { text: '?' },
    sequence: 1,
  });

  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 2,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 3,
    toolCall: { callID: 'call-1', input: { url: 'https://theverge.com/' }, tool: 'web.fetch' },
  });

  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    thread: 'conversation',
    toolCall: { callID: 'call-1', content: { result: { status: 200 } }, outcome: 'result' },
  });

  const reply = buildMockLogRecord({ kind: 'model.reply', message: { text: '!' }, sequence: 5 });
  const ended = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 6 });
  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 7 });

  expect(buildActivity([question, started, called, result, reply, ended, committed])).toStrictEqual(
    [
      { kind: 'message', record: question },
      {
        calls: [
          {
            callID: 'call-1',
            content: { result: { status: 200 } },
            input: { url: 'https://theverge.com/' },
            outcome: 'result',
            result: { kind: 'tool_result', sequence: 4, thread: 'conversation' },
            tool: 'web.fetch',
          },
        ],
        durationMs: expect.toBeNumber(),
        key: 2,
        kind: 'step',
        records: [started, called, result, ended, committed],
        status: 'done',
        stepKey: 'step-1',
        taskID: 'conversation',
      },
      { kind: 'message', record: reply },
    ],
  );
});

test('it keeps a forgotten message on its own in place of folding it into a step', () => {
  const forgotten = buildMockLogRecord({ kind: 'owner_message', sequence: 1 });

  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 2,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  expect(buildActivity([forgotten, started]).at(0)).toStrictEqual({
    kind: 'message',
    record: forgotten,
  });
});

test('it keeps a reset on its own in place of folding it into a step', () => {
  const reset = buildMockLogRecord({ kind: 'log_reset', sequence: 1 });

  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 2,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  expect(buildActivity([reset, started]).at(0)).toStrictEqual({ kind: 'reset', record: reset });
});

test('it shows a kept moment on its own after the step that kept it', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const kept = buildMockLogRecord({
    kind: 'moment_kept',
    moment: { momentID: '5d1c9e2a-7b3f-4a6d-8c0e-1f2a3b4c5d6e', shortID: 'q4n8v2hw6t' },
    sequence: 2,
  });

  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 3 });

  expect(buildActivity([started, kept, committed]).map((item) => item.kind)).toStrictEqual([
    'step',
    'moment',
  ]);
});

test('it keeps a task message, an exchange notice and a stop each on its own line', () => {
  const message = buildMockLogRecord({
    kind: 'task_message',
    sequence: 1,
    taskMessage: {
      from: 'k3vq8m2xpa',
      fromName: 'Garden plan',
      hop: 1,
      kind: 'question',
      messageID: 'm7q2x9k4pa',
      text: 'Which bed gets the beans?',
      to: 'conversation',
      woke: true,
    },
  });

  const notice = buildMockLogRecord({
    exchangeNotice: {
      link: { label: 'Open the exchange', messageID: 'm7q2x9k4pa', taskID: 'p7hd2wq9zn' },
      text: 'Garden plan and Seed order exchanged 21 messages with no outside cause.',
    },
    kind: 'task.exchange_limited',
    sequence: 2,
  });

  const stop = buildMockLogRecord({
    kind: 'task.stopped',
    sequence: 3,
    stop: { cancelledActions: [] },
  });

  expect(buildActivity([message, notice, stop]).map((item) => item.kind)).toStrictEqual([
    'taskMessage',
    'exchange',
    'stop',
  ]);
});

test('it keeps a reminder on its own line', () => {
  const reminder = buildMockLogRecord({
    kind: 'trigger.fired',
    reminder: {
      name: 'Dentist',
      note: 'Call the dentist.',
      lateBySeconds: null,
      scheduledFor: '2027-03-09T03:00:00.000Z',
    },
    sequence: 1,
  });

  expect(buildActivity([reminder])).toStrictEqual([
    {
      kind: 'reminder',
      record: reminder,
      reminder: {
        name: 'Dentist',
        note: 'Call the dentist.',
        lateBySeconds: null,
        scheduledFor: '2027-03-09T03:00:00.000Z',
      },
    },
  ]);
});

test('it keeps a skill notice on its own line', () => {
  const applied = buildMockLogRecord({
    kind: 'skills.write_applied',
    sequence: 1,
    skillNotice: {
      name: 'kite-forecast',
      skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      isNew: true,
      ruleID: 'allow-skill-writes',
    },
  });

  expect(buildActivity([applied])).toStrictEqual([
    {
      kind: 'skill',
      record: applied,
      notice: {
        name: 'kite-forecast',
        skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        isNew: true,
        ruleID: 'allow-skill-writes',
      },
    },
  ]);
});

test('it takes the sender of a received task message as its other end', () => {
  const message = buildMockLogRecord({
    kind: 'task_message',
    taskMessage: {
      from: 'k3vq8m2xpa',
      fromName: 'Garden plan',
      hop: 2,
      kind: 'report',
      messageID: 'm7q2x9k4pa',
      text: 'The beans are in.',
      to: 'conversation',
      woke: true,
    },
  });

  expect(buildActivity([message])).toStrictEqual([
    {
      kind: 'taskMessage',
      message: {
        direction: 'received',
        hop: 2,
        kind: 'report',
        messageID: 'm7q2x9k4pa',
        taskID: 'k3vq8m2xpa',
        taskName: 'Garden plan',
        text: 'The beans are in.',
        woke: true,
      },
      record: message,
    },
  ]);
});

test('it collects the messages a step sent, with the receiver as their other end', () => {
  const records = [
    buildMockLogRecord({
      kind: 'task.step_started',
      sequence: 1,
      task: { stepKey: 'step-1', taskID: 'conversation' },
    }),
    buildMockLogRecord({
      kind: 'tool_called',
      sequence: 2,
      toolCall: {
        callID: 'call-1',
        input: { body: 'Plan the bean bed.', kind: 'request', to: 'k3vq8m2xpa' },
        tool: 'task.message',
      },
    }),
    buildMockLogRecord({
      kind: 'tool_result',
      sequence: 3,
      toolCall: {
        callID: 'call-1',
        content: { result: { hop: 1, messageID: 'r4t8w2qz6n', woke: true } },
        outcome: 'result',
      },
    }),
    buildMockLogRecord({ kind: 'task.step_committed', sequence: 4 }),
  ];

  expect(buildActivity(records)).toStrictEqual([
    expect.objectContaining({
      kind: 'step',
      sentMessages: [
        {
          direction: 'sent',
          hop: 1,
          kind: 'request',
          messageID: 'r4t8w2qz6n',
          taskID: 'k3vq8m2xpa',
          text: 'Plan the bean bed.',
          woke: true,
        },
      ],
    }),
  ]);
});

test('it folds a record before a step into the step that follows it', () => {
  const created = buildMockLogRecord({
    kind: 'task.created',
    sequence: 1,
    task: { taskID: 'conversation' },
  });

  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 2,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  expect(buildActivity([created, started])).toStrictEqual([
    {
      calls: [],
      key: 1,
      kind: 'step',
      records: [created, started],
      status: 'running',
      stepKey: 'step-1',
      taskID: 'conversation',
    },
  ]);
});

test.each([
  ['task.step_errored', 'failed'],
  ['task.step_interrupted', 'interrupted'],
])('it marks a step that ends with %s as %s', (kind, status) => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { taskID: 'conversation' },
  });

  const end = buildMockLogRecord({ kind, sequence: 2, task: { taskID: 'conversation' } });

  expect(buildActivity([started, end])).toMatchObject([{ kind: 'step', status }]);
});

test('it closes a step that started before the page at its end record, with its status', () => {
  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 41,
    toolCall: { callID: 'call-1', tool: 'web.fetch' },
  });

  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 42,
    thread: 'conversation',
    toolCall: { callID: 'call-1', outcome: 'error' },
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 43,
    task: { error: 'the fetch timed out', stepKey: 'conversation:2', taskID: 'conversation' },
  });

  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 44 });
  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 45 });

  expect(buildActivity([called, result, errored, started, committed])).toStrictEqual([
    {
      calls: [
        {
          callID: 'call-1',
          outcome: 'error',
          result: { kind: 'tool_result', sequence: 42, thread: 'conversation' },
          tool: 'web.fetch',
        },
      ],
      error: 'the fetch timed out',
      key: 41,
      kind: 'step',
      records: [called, result, errored],
      status: 'failed',
      stepKey: 'conversation:2',
      taskID: 'conversation',
    },
    {
      calls: [],
      durationMs: expect.toBeNumber(),
      key: 44,
      kind: 'step',
      records: [started, committed],
      status: 'done',
    },
  ]);
});

test.each([
  ['task.step_committed', 'done'],
  ['task.step_errored', 'failed'],
  ['task.step_interrupted', 'interrupted'],
])('it marks a step that started before the page and ends with %s as %s', (kind, status) => {
  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 1,
    toolCall: { callID: 'call-1', tool: 'web.fetch' },
  });

  const end = buildMockLogRecord({ kind, sequence: 2 });

  expect(buildActivity([called, end])).toMatchObject([{ records: [called, end], status }]);
});

test('it carries the error of a failed step', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'conversation:4', taskID: 'conversation' },
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 2,
    task: {
      error: 'the model profile is unreachable',
      stepKey: 'conversation:4',
      taskID: 'conversation',
    },
  });

  expect(buildActivity([started, errored])).toStrictEqual([
    {
      calls: [],
      durationMs: expect.toBeNumber(),
      error: 'the model profile is unreachable',
      key: 1,
      kind: 'step',
      records: [started, errored],
      status: 'failed',
      stepKey: 'conversation:4',
      taskID: 'conversation',
    },
  ]);
});

test('it joins each result to its call by the call ID', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const first = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-a', input: { url: 'https://a.test/' }, tool: 'web.fetch' },
  });

  const second = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 3,
    toolCall: { callID: 'call-b', input: { url: 'https://b.test/' }, tool: 'web.fetch' },
  });

  const secondResult = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    toolCall: { callID: 'call-b', outcome: 'error' },
  });

  expect(buildActivity([started, first, second, secondResult])).toMatchObject([
    {
      calls: [
        { callID: 'call-a', input: { url: 'https://a.test/' }, tool: 'web.fetch' },
        {
          callID: 'call-b',
          input: { url: 'https://b.test/' },
          outcome: 'error',
          tool: 'web.fetch',
        },
      ],
    },
  ]);
});

test('it groups the records after the last step on their own', () => {
  const created = buildMockLogRecord({
    kind: 'task.created',
    sequence: 1,
    task: { taskID: 'conversation' },
  });

  expect(buildActivity([created])).toStrictEqual([
    { calls: [], key: 1, kind: 'step', records: [created], status: 'done', taskID: 'conversation' },
  ]);
});

test('it times a step from its start to its end', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    recordedAt: new Date('2026-10-10T12:00:00.000Z'),
    sequence: 1,
  });

  const committed = buildMockLogRecord({
    kind: 'task.step_committed',
    recordedAt: new Date('2026-10-10T12:00:12.300Z'),
    sequence: 2,
  });

  expect(buildActivity([started, committed])).toMatchObject([{ durationMs: 12_300 }]);
});

test('it leaves a running step untimed', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  expect(buildActivity([started])).toStrictEqual([
    { calls: [], key: 1, kind: 'step', records: [started], status: 'running' },
  ]);
});

test('it collects what each recall of a step delivered, in order', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const first = buildMockLogRecord({
    kind: 'memory.recalled',
    recall: { items: [{ itemID: 'item-a', score: 0.61, version: 2 }] },
    sequence: 2,
  });

  const second = buildMockLogRecord({
    kind: 'memory.recalled',
    recall: { items: [{ itemID: 'item-b', version: 1 }] },
    sequence: 3,
  });

  expect(buildActivity([started, first, second])).toMatchObject([
    {
      memories: [
        { itemID: 'item-a', score: 0.61, version: 2 },
        { itemID: 'item-b', version: 1 },
      ],
    },
  ]);
});

test('it takes the context of the last turn end in a step that recorded one', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const first = buildMockLogRecord({
    context: { size: 34_200, window: 400_000 },
    kind: 'model.turn_ended',
    sequence: 2,
  });

  const second = buildMockLogRecord({
    context: { size: 41_000, window: 400_000 },
    kind: 'model.turn_ended',
    sequence: 3,
  });

  const unreported = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 4 });

  expect(buildActivity([started, first, second, unreported])).toMatchObject([
    { context: { size: 41_000, window: 400_000 } },
  ]);
});

test('it marks a step whose turn ended silently', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });
  const ended = buildMockLogRecord({ isSilentTurn: true, kind: 'model.turn_ended', sequence: 2 });

  expect(buildActivity([started, ended])).toStrictEqual([
    {
      calls: [],
      isSilent: true,
      key: 1,
      kind: 'step',
      records: [started, ended],
      status: 'running',
    },
  ]);
});

test('it leaves unmarked a step whose turn replied', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });
  const ended = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 2 });

  expect(buildActivity([started, ended])).toStrictEqual([
    { calls: [], key: 1, kind: 'step', records: [started, ended], status: 'running' },
  ]);
});

test('it collects each compaction of a step with the sequence of its record, in order', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const first = buildMockLogRecord({
    compaction: { postTokens: 42_000, preTokens: 384_000, trigger: 'auto' },
    kind: 'model.compacted',
    sequence: 2,
  });

  const second = buildMockLogRecord({
    compaction: { preTokens: 391_000, trigger: 'manual' },
    kind: 'model.compacted',
    sequence: 3,
  });

  expect(buildActivity([started, first, second])).toMatchObject([
    {
      compactions: [
        { postTokens: 42_000, preTokens: 384_000, sequence: 2, trigger: 'auto' },
        { preTokens: 391_000, sequence: 3, trigger: 'manual' },
      ],
    },
  ]);
});

test('it collects each summary a step committed with the sequence of its record', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const summarized = buildMockLogRecord({
    kind: 'model.session_summarized',
    sequence: 2,
    summary: { contextSize: 165_000, summaryTokens: 1200, trigger: 'threshold' },
  });

  expect(buildActivity([started, summarized])).toMatchObject([
    {
      summaries: [{ contextSize: 165_000, sequence: 2, summaryTokens: 1200, trigger: 'threshold' }],
    },
  ]);
});

test('it collects each rebuild a step committed with the sequence of its record', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const opened = buildMockLogRecord({
    kind: 'model.session_opened',
    sequence: 2,
    rebuild: { reason: 'lost' },
  });

  expect(buildActivity([started, opened])).toStrictEqual([
    {
      calls: [],
      key: 1,
      kind: 'step',
      rebuilds: [{ reason: 'lost', sequence: 2 }],
      records: [started, opened],
      status: 'running',
    },
  ]);
});

test('it counts a recall that delivered nothing as a recall', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const recalled = buildMockLogRecord({
    kind: 'memory.recalled',
    recall: { items: [] },
    sequence: 2,
  });

  expect(buildActivity([started, recalled])).toMatchObject([{ memories: [] }]);
});

test('it marks a tool call removed when its result record is removed', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-1', tool: 'web.fetch' },
  });

  const result = buildMockLogRecord({
    isRemoved: true,
    kind: 'tool_result',
    sequence: 3,
    thread: 'conversation',
    toolCall: { callID: 'call-1', outcome: 'result' },
  });

  const calls = buildActivity([started, called, result]).flatMap((item) =>
    item.kind === 'step' ? item.calls : [],
  );

  expect(calls).toStrictEqual([
    {
      callID: 'call-1',
      isRemoved: true,
      outcome: 'result',
      result: { kind: 'tool_result', sequence: 3, thread: 'conversation' },
      tool: 'web.fetch',
    },
  ]);
});

test('it names the record and thread of a call result, and none for a call without one', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    thread: 'conversation',
    toolCall: { callID: 'call-1', tool: 'web.fetch' },
  });

  const answered = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 3,
    thread: 'conversation',
    toolCall: { callID: 'call-2', tool: 'web.fetch' },
  });

  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    thread: 'conversation',
    toolCall: { callID: 'call-2', outcome: 'result' },
  });

  const calls = buildActivity([started, called, answered, result]).flatMap((item) =>
    item.kind === 'step' ? item.calls : [],
  );

  expect(calls.map((call) => call.result)).toStrictEqual([
    undefined,
    { kind: 'tool_result', sequence: 4, thread: 'conversation' },
  ]);
});

test('it makes an activity item of the record that created a proposal', () => {
  const record = buildMockLogRecord({
    kind: 'policy.action_proposed',
    sequence: 7,
    proposal: { proposalID: 'c3d7e9a1', shortID: 'xk3p9q2w7a' },
  });

  expect(buildActivity([record])).toStrictEqual([
    { kind: 'proposal', record, proposal: { proposalID: 'c3d7e9a1', shortID: 'xk3p9q2w7a' } },
  ]);
});

test('it keeps a definition change as an item of its own with its notice', () => {
  const notice = {
    definitionID: 'water-the-tomatoes',
    name: 'Water the tomatoes',
    operation: 'add',
    shortID: 'k3x9m2p7qa',
    changeID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    hasVersion: true,
    rendered: 'every Friday at 08:00',
    next: 'Fri 12 Mar',
    state: 'in_force',
    isUnreadable: false,
  } as const;

  const changed = buildMockLogRecord({
    kind: 'definition.changed',
    definitionNotice: notice,
    sequence: 1,
    thread: 'conversation',
  });

  expect(buildActivity([changed])).toStrictEqual([{ kind: 'definition', record: changed, notice }]);
});

test('it reads an earlier definition notice as superseded once a later change of the same definition follows', () => {
  const notice = {
    definitionID: 'water-the-tomatoes',
    name: 'Water the tomatoes',
    operation: 'add',
    shortID: 'k3x9m2p7qa',
    changeID: 'change-one',
    hasVersion: true,
    rendered: 'every Friday at 08:00',
    next: 'Fri 12 Mar',
    state: 'in_force',
    isUnreadable: false,
  } as const;

  const first = buildMockLogRecord({
    kind: 'definition.changed',
    definitionNotice: notice,
    sequence: 1,
    thread: 'conversation',
  });

  const secondNotice = {
    ...notice,
    operation: 'change',
    shortID: 'w5n1c8d3ra',
    changeID: 'change-two',
  } as const;

  const second = buildMockLogRecord({
    kind: 'definition.changed',
    definitionNotice: {
      ...notice,
      operation: 'change',
      shortID: 'w5n1c8d3ra',
      changeID: 'change-two',
    },
    sequence: 2,
    thread: 'conversation',
  });

  expect(buildActivity([first, second])).toStrictEqual([
    { kind: 'definition', record: first, notice: { ...notice, state: 'superseded', next: null } },
    { kind: 'definition', record: second, notice: secondNotice },
  ]);
});

test('it carries the cause of a failed step whose reason the client knows', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'task-a:2', taskID: 'task-a' },
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 2,
    task: {
      error: 'the model gateway has no login',
      cause: 'ChatGPT login needed: the operator runs model-gateway chatgpt-login',
      reason: 'model_auth.chatgpt_login',
      stepKey: 'task-a:2',
      taskID: 'task-a',
    },
  });

  expect(buildActivity([started, errored])).toMatchObject([
    {
      cause: 'ChatGPT login needed: the operator runs model-gateway chatgpt-login',
      status: 'failed',
    },
  ]);
});

test('it carries no cause for a failed step whose reason the client does not know', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'task-a:2', taskID: 'task-a' },
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 2,
    task: { reason: 'sandbox_host', stepKey: 'task-a:2', taskID: 'task-a' },
  });

  expect(buildActivity([started, errored])).not.toContainEqual(
    expect.objectContaining({ cause: expect.anything() }),
  );
});

test('it splits a step of text, tool, text, tool and text at each reply', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const first = buildMockLogRecord({ kind: 'model.reply', message: { text: 'One.' }, sequence: 2 });

  const calledA = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 3,
    toolCall: { callID: 'call-a', input: {}, tool: 'web.fetch' },
  });

  const resultA = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    toolCall: { callID: 'call-a', content: {}, outcome: 'result' },
  });

  const second = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Two.' },
    sequence: 5,
  });

  const calledB = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 6,
    toolCall: { callID: 'call-b', input: {}, tool: 'web_search' },
  });

  const resultB = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 7,
    toolCall: { callID: 'call-b', content: {}, outcome: 'result' },
  });

  const third = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Three.' },
    sequence: 8,
  });

  const ended = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 9 });
  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 10 });

  const items = buildActivity([
    started,
    first,
    calledA,
    resultA,
    second,
    calledB,
    resultB,
    third,
    ended,
    committed,
  ]);

  expect(
    items.map((item) =>
      item.kind === 'step'
        ? {
            key: item.key,
            records: item.records.map((record) => record.sequence),
            calls: item.calls.map((call) => call.callID),
            status: item.status,
            isContinued: item.isContinued,
            durationMs: item.durationMs === undefined ? 'none' : 'timed',
            taskID: item.taskID,
          }
        : { message: item.record.sequence },
    ),
  ).toStrictEqual([
    {
      key: 1,
      records: [1],
      calls: [],
      status: 'done',
      isContinued: undefined,
      durationMs: 'none',
      taskID: 'conversation',
    },
    { message: 2 },
    {
      key: 3,
      records: [3, 4],
      calls: ['call-a'],
      status: 'done',
      isContinued: true,
      durationMs: 'none',
      taskID: 'conversation',
    },
    { message: 5 },
    {
      key: 6,
      records: [6, 7, 9, 10],
      calls: ['call-b'],
      status: 'done',
      isContinued: true,
      durationMs: 'timed',
      taskID: 'conversation',
    },
    { message: 8 },
  ]);
});

test('it keeps the status of a running step on its last segment', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-a', input: {}, tool: 'web.fetch' },
  });

  const reply = buildMockLogRecord({ kind: 'model.reply', message: { text: 'One.' }, sequence: 3 });

  const calledB = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 4,
    toolCall: { callID: 'call-b', input: {}, tool: 'web_search' },
  });

  const items = buildActivity([started, called, reply, calledB]);

  expect(
    items.map((item) => (item.kind === 'step' ? item.status : item.record.sequence)),
  ).toStrictEqual(['done', 3, 'running']);
});

test('it splits a step around an owner message that landed inside it', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const calledA = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-a', input: {}, tool: 'web.fetch' },
  });

  const question = buildMockLogRecord({
    kind: 'owner_message',
    message: { text: 'And the shed?' },
    sequence: 3,
  });

  const calledB = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 4,
    toolCall: { callID: 'call-b', input: {}, tool: 'web_search' },
  });

  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 5 });
  const items = buildActivity([started, calledA, question, calledB, committed]);

  expect(
    items.map((item) =>
      item.kind === 'step'
        ? { key: item.key, calls: item.calls.map((call) => call.callID), status: item.status }
        : { message: item.record.sequence },
    ),
  ).toStrictEqual([
    { key: 1, calls: ['call-a'], status: 'done' },
    { message: 3 },
    { key: 4, calls: ['call-b'], status: 'done' },
  ]);
});

test('it voids the replies of a step that failed and leaves the rerun alone', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const draft = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Draft.' },
    sequence: 2,
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 3,
    task: {
      stepKey: 'step-1',
      taskID: 'conversation',
      cause: 'Claude is overloaded',
      reason: 'model_api.overloaded',
      error: 'overloaded',
    },
  });

  const rerun = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 4,
    task: { stepKey: 'step-2', taskID: 'conversation' },
  });

  const final = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Final.' },
    sequence: 5,
  });

  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 6 });
  const items = buildActivity([started, draft, errored, rerun, final, committed]);

  const replies = items
    .filter((item) => item.kind === 'message')
    .map((item) => ({
      reply: item.record.sequence,
      message: item.record.message,
      cause: item.cause,
    }));

  expect(replies).toStrictEqual([
    {
      reply: 2,
      message: { text: 'Draft.', isVoided: true, voidReason: 'attempt_failed' },
      cause: 'Claude is overloaded',
    },
    { reply: 5, message: { text: 'Final.' }, cause: undefined },
  ]);
});

test('it voids the reply of an interrupted step as a lost attempt', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const draft = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Draft.' },
    sequence: 2,
  });

  const interrupted = buildMockLogRecord({
    kind: 'task.step_interrupted',
    sequence: 3,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const reply = buildActivity([started, draft, interrupted]).find(
    (item) => item.kind === 'message',
  );

  expect(reply?.record.message).toStrictEqual({
    text: 'Draft.',
    isVoided: true,
    voidReason: 'attempt_lost',
  });
});

test('it keeps a call with its result when an owner message lands between them', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-a', input: { url: 'https://a.test/' }, tool: 'web.fetch' },
  });

  const question = buildMockLogRecord({
    kind: 'owner_message',
    message: { text: 'And the shed?' },
    sequence: 3,
  });

  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    toolCall: { callID: 'call-a', outcome: 'result' },
  });

  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 5 });
  const items = buildActivity([started, called, question, result, committed]);

  expect(
    items.map((item) =>
      item.kind === 'step'
        ? { calls: item.calls.map((call) => [call.callID, call.tool, call.outcome]) }
        : { message: item.record.sequence },
    ),
  ).toStrictEqual([{ calls: [['call-a', 'web.fetch', 'result']] }, { message: 3 }]);
});

test('it collects a file sent across an owner message in the segment of its call', () => {
  const started = buildMockLogRecord({ kind: 'task.step_started', sequence: 1 });

  const called = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-1', input: { file: 'p3n8x2c7ke' }, tool: 'file.send' },
  });

  const question = buildMockLogRecord({
    kind: 'owner_message',
    message: { text: 'Thanks.' },
    sequence: 3,
  });

  const result = buildMockLogRecord({
    kind: 'tool_result',
    sequence: 4,
    toolCall: {
      callID: 'call-1',
      content: {
        result: { file: 'p3n8x2c7ke', name: 'orders.csv', bytes: 812, mediaType: 'text/csv' },
      },
      outcome: 'result',
    },
  });

  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 5 });
  const items = buildActivity([started, called, question, result, committed]);

  expect(
    items.flatMap((item) =>
      item.kind === 'step' ? [(item.sentFiles ?? []).map((file) => file.name)] : [],
    ),
  ).toStrictEqual([['orders.csv']]);
});

test('it voids a reply that precedes the end record of a step that started before the page', () => {
  const draft = buildMockLogRecord({
    kind: 'model.reply',
    message: { text: 'Draft.' },
    sequence: 2,
  });

  const errored = buildMockLogRecord({
    kind: 'task.step_errored',
    sequence: 3,
    task: {
      stepKey: 'step-1',
      taskID: 'conversation',
      cause: 'Claude is overloaded',
      reason: 'model_api.overloaded',
      error: 'overloaded',
    },
  });

  const items = buildActivity([draft, errored]);

  expect(
    items.flatMap((item) =>
      item.kind === 'message' ? [{ message: item.record.message, cause: item.cause }] : [],
    ),
  ).toStrictEqual([
    {
      message: { text: 'Draft.', isVoided: true, voidReason: 'attempt_failed' },
      cause: 'Claude is overloaded',
    },
  ]);
});

test('it shows one line for a place that a turn acted at on both sides of a reply', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const calledA = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 2,
    toolCall: { callID: 'call-a', input: {}, tool: 'mail.send' },
  });

  const actedA = buildMockLogRecord({
    kind: 'places.acted',
    sequence: 3,
    placeActed: { place: 'tickets.example.com', tool: 'mail.send' },
  });

  const reply = buildMockLogRecord({ kind: 'model.reply', message: { text: 'One.' }, sequence: 4 });

  const calledB = buildMockLogRecord({
    kind: 'tool_called',
    sequence: 5,
    toolCall: { callID: 'call-b', input: {}, tool: 'mail.send' },
  });

  const actedB = buildMockLogRecord({
    kind: 'places.acted',
    sequence: 6,
    placeActed: { place: 'tickets.example.com', tool: 'mail.send' },
  });

  const ended = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 7 });
  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 8 });
  const items = buildActivity([started, calledA, actedA, reply, calledB, actedB, ended, committed]);

  expect(
    items.flatMap((item) => (item.kind === 'step' ? [item.placeActs ?? []] : [])),
  ).toStrictEqual([
    [],
    [{ place: 'tickets.example.com', tools: [{ tool: 'mail.send', count: 2 }] }],
  ]);
});

test('it puts the notice of a narrowed place on the step that holds its record', () => {
  const started = buildMockLogRecord({
    kind: 'task.step_started',
    sequence: 1,
    task: { stepKey: 'step-1', taskID: 'conversation' },
  });

  const narrowed = buildMockLogRecord({
    kind: 'places.narrowed',
    sequence: 2,
    placeNarrowed: { place: 'tickets.example.com', trust: 'known', isRemoved: false },
  });

  const ended = buildMockLogRecord({ kind: 'model.turn_ended', sequence: 3 });
  const committed = buildMockLogRecord({ kind: 'task.step_committed', sequence: 4 });
  const items = buildActivity([started, narrowed, ended, committed]);

  expect(
    items.flatMap((item) => (item.kind === 'step' ? [item.placeNarrowings] : [])),
  ).toStrictEqual([[{ place: 'tickets.example.com', trust: 'known', isRemoved: false }]]);
});
