import { expect, test } from 'bun:test';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord, RenewalReason, RequestPurpose } from '../state/types.ts';
import { pickStep } from './pick-step.ts';
import type { StepFacts } from './pick-step.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'atMs' | 'erased'>
    : never
  : never;

function setupTest(hasContext = false) {
  const facts: StepFacts = {
    settings: {
      contextWindow: 1000,
      compactionThreshold: 0.8,
      compactionFailureLimit: 3,
      unansweredLimit: 2,
      retryDelayMs: 1000,
      maxRetryDelayMs: 1500,
      headsUp: 0.7,
      minRecheckMs: 100,
    },
    pictureLimit: { count: 2, bytes: 1000 },
    hasContext,
    isLasting: false,
    newMessageID: null,
    requestLimit: 3,
    scopeID: null,
    nowMs: 1_000_000,
    model: null,
    provider: null,
    connectedSeq: null,
    digest: null,
  };

  const source = { type: 'conversation.message', id: 'm-1' };

  return {
    facts,
    source,

    // A thread's records in seq order, from short specs.
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, {
          seq: index + 1,
          eventID: `e-${index + 1}`,
          atMs: index + 1,
          erased: false,
        }),
      ),
    input: (turnID = 't-1'): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID,
      wake: false,
      messageID: 'm-1',
      source,
      sentAtMs: 1,
    }),
    wake: (turnID = 't-1'): RecordSpec => ({ kind: 'input', turnID, wake: true, key: 'clock-1' }),
    started: (requestID = 'r-1', turnID = 't-1'): RecordSpec => ({
      kind: 'request-started',
      turnID,
      requestID,
      purpose: 'turn',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    }),
    answer: (requestID: string, contextTokens: number | null, turnID = 't-1'): RecordSpec => ({
      kind: 'message',
      turnID,
      requestID,
      stop: 'end',
      toolUses: [],
      contextTokens,
      reply: null,
    }),
    toolUses: (requestID = 'r-1', ids: readonly string[] = ['c-1', 'c-2']): RecordSpec => ({
      kind: 'message',
      turnID: 't-1',
      requestID,
      stop: 'tool_uses',
      toolUses: ids.map((id) => ({ id, name: 'notes.write' })),
      contextTokens: 100,
      reply: null,
    }),
    ended: (toolUseID: string, outcome: 'done' | 'stopped' = 'done'): RecordSpec => ({
      kind: 'tool-use-ended',
      turnID: 't-1',
      toolUseID,
      outcome,
      shownItems: [],
      loads: [],
      endsTurn: false,
      hasChanged: false,
    }),
    endedSilently: (toolUseID: string): RecordSpec => ({
      kind: 'tool-use-ended',
      turnID: 't-1',
      toolUseID,
      outcome: 'done',
      shownItems: [],
      loads: [],
      endsTurn: true,
      hasChanged: false,
    }),
    compacting: (requestID: string, turnID = 't-1'): RecordSpec => ({
      kind: 'request-started',
      turnID,
      requestID,
      purpose: 'compaction',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    }),
    renewed: (reason: RenewalReason): RecordSpec => ({
      kind: 'renewed',
      zone: 'UTC',
      reason,
      afterMessageID: null,
    }),
    failed: (
      requestID: string,
      error: FailureKind,
      purpose: RequestPurpose = 'turn',
      turnID = 't-1',
    ): RecordSpec => ({
      kind: 'request-ended',
      turnID,
      requestID,
      purpose,
      outcome: 'failed',
      error,
    }),
    cut: (requestID: string, purpose: RequestPurpose = 'turn'): RecordSpec => ({
      kind: 'request-ended',
      turnID: 't-1',
      requestID,
      purpose,
      outcome: 'interrupted',
      error: null,
    }),
    turnEnded: (turnID = 't-1'): RecordSpec => ({
      kind: 'turn-ended',
      turnID,
      outcome: 'finished',
      silent: false,
      omitted: false,
    }),
  };
}

test('it waits for new messages on a thread with no open turn', () => {
  const ctx = setupTest();
  const ended = ctx.build(ctx.input(), ctx.turnEnded());

  expect([pickStep([], ctx.facts), pickStep(ended, ctx.facts)]).toStrictEqual([
    { kind: 'idle' },
    { kind: 'idle' },
  ]);
});

test.each([
  { limit: 1, step: { kind: 'end-turn', turnID: 't-1', end: { outcome: 'limit' } } },
  { limit: 2, step: { kind: 'compact', turnID: 't-1', contextTokens: 900 } },
  { limit: null, step: { kind: 'compact', turnID: 't-1', contextTokens: 900 } },
])(
  'it counts summary calls under the existing request limit of $limit and keeps the starting size',
  (row) => {
    const ctx = setupTest();

    const records = ctx.build(
      ctx.answer('r-0', 900, 't-0'),
      ctx.turnEnded('t-0'),
      ctx.input(),
      ctx.compacting('r-1'),
      ctx.toolUses('r-1', ['c-1']),
      ctx.ended('c-1'),
    );

    expect(
      pickStep(records, { ...ctx.facts, requestLimit: row.limit, isLasting: row.limit === null }),
    ).toStrictEqual(row.step);
  },
);

test('it sends the first request of a turn that holds a new message', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input());

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it reads the context once before the first request when a reader is wired', () => {
  const ctx = setupTest(true);
  const fresh = ctx.build(ctx.input());

  const read = ctx.build(ctx.input(), {
    kind: 'context',
    zone: 'UTC',
    turnID: 't-1',
    shownItems: [],
  });

  expect([pickStep(fresh, ctx.facts), pickStep(read, ctx.facts)]).toStrictEqual([
    { kind: 'context', turnID: 't-1' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test('it reads the context again for a message that joined the turn, and for a rebuilt transcript', () => {
  const ctx = setupTest(true);

  const context: RecordSpec = {
    kind: 'context',
    zone: 'UTC',
    turnID: 't-1',
    shownItems: [],
  };

  const joined = ctx.build(
    ctx.input(),
    context,
    ctx.started(),
    ctx.toolUses('r-1', ['c-1']),
    ctx.ended('c-1'),
    ctx.input(),
  );

  const rebuilt = ctx.build(ctx.input(), context, ctx.renewed('forget'));
  const reread = ctx.build(ctx.input(), context, ctx.renewed('forget'), context);

  expect([
    pickStep(joined, ctx.facts),
    pickStep(rebuilt, ctx.facts),
    pickStep(reread, ctx.facts),
  ]).toStrictEqual([
    { kind: 'context', turnID: 't-1' },
    { kind: 'context', turnID: 't-1' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test('it ends a request that a killed round left open as interrupted before anything else, with its start time', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input(), ctx.started());

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'close-request',
    turnID: 't-1',
    requestID: 'r-1',
    purpose: 'turn',
    startedAtMs: 2,
    startedSeq: 2,
    sentTo: { provider: 'greenhouse', model: 'greenhouse-1' },
  });
});

test("it runs an answer's tool uses in order and sends the next request once each has a result", () => {
  const ctx = setupTest();
  const round = [ctx.input(), ctx.started(), ctx.toolUses()];
  const none = ctx.build(...round);
  const first = ctx.build(...round, ctx.ended('c-1'));
  const both = ctx.build(...round, ctx.ended('c-1'), ctx.ended('c-2'));

  expect([
    pickStep(none, ctx.facts),
    pickStep(first, ctx.facts),
    pickStep(both, ctx.facts),
  ]).toStrictEqual([
    { kind: 'tool-use', turnID: 't-1', ref: { id: 'c-1', name: 'notes.write' } },
    { kind: 'tool-use', turnID: 't-1', ref: { id: 'c-2', name: 'notes.write' } },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test('it never sends again a tool use whose intent has no result, and gives it an unknown end', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started(), ctx.toolUses(), {
    kind: 'tool-use-started',
    turnID: 't-1',
    toolUseID: 'c-1',
    name: 'notes.write',
  });

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'end-tool-use', ref: { id: 'c-1' } });
});

test('it ends a tool use that the host stopped as one that a crash cut', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.toolUses(),
    { kind: 'tool-use-started', turnID: 't-1', toolUseID: 'c-1', name: 'notes.write' },
    ctx.ended('c-1', 'stopped'),
  );

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'end-tool-use', ref: { id: 'c-1' } });
});

test('it ends the turn on an interrupt, after it closes the open request', () => {
  const ctx = setupTest();
  const interrupt: RecordSpec = { kind: 'interrupt', turnID: 't-1' };
  const open = ctx.build(ctx.input(), ctx.started(), interrupt);

  const closed = ctx.build(ctx.input(), ctx.started(), interrupt, {
    kind: 'request-ended',
    turnID: 't-1',
    requestID: 'r-1',
    purpose: 'turn',
    outcome: 'interrupted',
    error: null,
  });

  expect([pickStep(open, ctx.facts), pickStep(closed, ctx.facts)]).toMatchObject([
    { kind: 'close-request' },
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'interrupted' } },
  ]);
});

test('it ignores an interrupt of an earlier turn', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.answer('r-1', null),
    ctx.turnEnded(),
    { kind: 'interrupt', turnID: 't-1' },
    ctx.input('t-2'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-2',
    cutBy: null,
  });
});

test.each([{ isLasting: true }, { isLasting: false }])(
  'it asks for the model again at once after a refused key, with isLasting $isLasting',
  (row) => {
    const ctx = setupTest();
    const records = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'auth'));

    expect(pickStep(records, { ...ctx.facts, ...row, nowMs: 3 })).toStrictEqual({
      kind: 'request',
      turnID: 't-1',
      cutBy: null,
    });
  },
);

test('it counts no refused key as a try, and waits a little longer after each one in a row', () => {
  const ctx = setupTest();

  const refusals = [1, 2, 3].flatMap((count) => [
    ctx.started(`r-${String(count)}`),
    ctx.failed(`r-${String(count)}`, 'auth'),
  ]);

  const records = ctx.build(ctx.input(), ...refusals);

  expect([
    pickStep(records, { ...ctx.facts, nowMs: 7 }),
    pickStep(records, { ...ctx.facts, nowMs: 207 }),
  ]).toStrictEqual([
    { kind: 'wait', untilMs: 207, reason: 'auth' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test.each([
  { name: 'waits out the pause while the key is the same', connectedSeq: 1, kind: 'wait' },
  { name: 'sends at once with a key connected since', connectedSeq: 8, kind: 'request' },
])('it $name, after 3 refusals in a row', (row) => {
  const ctx = setupTest();

  const refusals = [1, 2, 3].flatMap((count) => [
    ctx.started(`r-${String(count)}`),
    ctx.failed(`r-${String(count)}`, 'auth'),
  ]);

  const records = ctx.build(ctx.input(), ...refusals);
  const step = pickStep(records, { ...ctx.facts, connectedSeq: row.connectedSeq, nowMs: 8 });

  expect(step.kind).toBe(row.kind);
});

test.each([
  {
    title: 'holds a request to the provider that asked for a wait',
    connectedSeq: 1,
    provider: 'greenhouse',
    step: { kind: 'wait', untilMs: 5000, reason: 'rate_limit' },
  },
  {
    title: 'holds no request with a new key',
    connectedSeq: 6,
    provider: 'greenhouse',
    step: { kind: 'request', turnID: 't-1', cutBy: null },
  },
  {
    title: 'holds no request to another provider',
    connectedSeq: 1,
    provider: 'orchard',
    step: { kind: 'request', turnID: 't-1', cutBy: null },
  },
] as const)('it $title, once a message cut the wait and the key was refused', (row) => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'rate_limit',
      retryAtMs: 5000,
    },
    ctx.started('r-2'),
    ctx.failed('r-2', 'auth'),
  );

  const step = pickStep(records, {
    ...ctx.facts,
    provider: row.provider,
    connectedSeq: row.connectedSeq,
    nowMs: 5,
  });

  expect(step).toStrictEqual(row.step);
});

test('it waits for the later time when a rate limit and refused keys both hold the request', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'rate_limit',
      retryAtMs: 5000,
    },
    ctx.started('r-2'),
    ctx.failed('r-2', 'auth'),
    ctx.started('r-3'),
    ctx.failed('r-3', 'auth'),
  );

  expect(pickStep(records, { ...ctx.facts, nowMs: 7 })).toStrictEqual({
    kind: 'wait',
    untilMs: 5000,
    reason: 'rate_limit',
  });
});

test('it holds a request to the provider that asked for a wait, also after another provider failed since', () => {
  const ctx = setupTest();
  const choice = { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' };

  const records = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'r-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'rate_limit',
      retryAtMs: 5000,
    },
    {
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'r-2',
      purpose: 'turn',
      contextWindow: 1000,
      choice: { ...choice, provider: 'orchard' },
    },
    ctx.failed('r-2', 'server_error'),
  );

  const step = pickStep(records, {
    ...ctx.facts,
    isLasting: true,
    provider: 'greenhouse',
    nowMs: 5,
  });

  expect(step).toStrictEqual({ kind: 'wait', untilMs: 5000, reason: 'rate_limit' });
});

test.each([
  { name: 'waits until the provider takes more', retryAtMs: 5000, untilMs: 5000 },
  { name: 'waits its own delay when that is longer', retryAtMs: 10, untilMs: 1003 },
  {
    name: 'waits a day at most, whatever the provider says',
    retryAtMs: 9_000_000_000,
    untilMs: 24 * 60 * 60_000 + 3,
  },
])('it $name', (row) => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started(), {
    kind: 'request-ended',
    turnID: 't-1',
    requestID: 'r-1',
    purpose: 'turn',
    outcome: 'failed',
    error: 'rate_limit',
    retryAtMs: row.retryAtMs,
  });

  expect(pickStep(records, { ...ctx.facts, nowMs: 3 })).toStrictEqual({
    kind: 'wait',
    untilMs: row.untilMs,
    reason: 'rate_limit',
  });
});

test.each([
  { cutBy: 'restart', isLasting: true, kind: 'end-turn' },
  { cutBy: 'forget', isLasting: true, kind: 'request' },
  { cutBy: 'forget', isLasting: false, kind: 'request' },
] as const)(
  'it gives $kind after requests that a $cutBy cut in a row, with isLasting $isLasting',
  (row) => {
    const ctx = setupTest();

    const cuts = [1, 2, 3].flatMap((count): RecordSpec[] => [
      ctx.started(`r-${String(count)}`),
      {
        kind: 'request-ended',
        turnID: 't-1',
        requestID: `r-${String(count)}`,
        purpose: 'turn',
        outcome: 'interrupted',
        error: null,
        cutBy: row.cutBy,
      },
    ]);

    const step = pickStep(ctx.build(ctx.input(), ...cuts), {
      ...ctx.facts,
      isLasting: row.isLasting,
      requestLimit: null,
    });

    expect(step.kind).toBe(row.kind);
  },
);

test('it counts the failed requests of a thread with a run from the last answer', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'rate_limit'),
    ctx.started('r-2'),
    ctx.toolUses('r-2', ['c-1']),
    ctx.ended('c-1'),
    ctx.started('r-3'),
    ctx.failed('r-3', 'rate_limit'),
  );

  expect(pickStep(records, { ...ctx.facts, requestLimit: null })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test.each([
  {
    title: 'goes on after failures at requests 5, 30 and 60 with every other one answered',
    requests: Array.from({ length: 60 }, (_, index) =>
      [5, 30, 60].includes(index + 1) ? 'failed' : 'answered',
    ),
    step: { kind: 'request', turnID: 't-1', cutBy: null },
  },
  {
    title: 'ends at the third failure in a row',
    requests: ['answered', 'failed', 'failed', 'failed'],
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 3 } },
    },
  },
  {
    title: 'ends at the third failure in a row when a message joined between them',
    requests: ['failed', 'failed', 'joined', 'failed'],
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 3 } },
    },
  },
  {
    title: 'lets the first cut after an answer go free again',
    requests: ['cut', 'cut', 'cut', 'answered', 'cut', 'cut', 'cut'],
    step: { kind: 'request', turnID: 't-1', cutBy: null },
  },
  {
    title: 'ends at the fourth cut after an answer',
    requests: ['cut', 'answered', 'cut', 'cut', 'cut', 'cut'],
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 3 } },
    },
  },
  {
    title: 'ends at the third failure when a summary came between them',
    requests: ['failed', 'failed', 'summarised', 'failed'],
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 3 } },
    },
  },
  {
    title: 'ends when restarts cut its summary four times',
    requests: ['cut-summary', 'cut-summary', 'cut-summary', 'cut-summary'],
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 3 } },
    },
  },
] as const)('it $title, on a thread with a run and a limit of 3', (row) => {
  const ctx = setupTest();

  const parts = {
    answered: (id: string) => [
      ctx.started(id),
      ctx.toolUses(id, [`c-${id}`]),
      ctx.ended(`c-${id}`),
    ],
    failed: (id: string) => [ctx.started(id), ctx.failed(id, 'rate_limit')],
    cut: (id: string) => [ctx.started(id), ctx.cut(id)],
    joined: () => [ctx.input()],
    summarised: (id: string) => [
      ctx.compacting(id),
      { kind: 'compacted', zone: 'UTC', turnID: 't-1', requestID: id } satisfies RecordSpec,
    ],
    'cut-summary': (id: string) => [ctx.compacting(id), ctx.cut(id, 'compaction')],
  };

  const records = ctx.build(
    ctx.input(),
    ...row.requests.flatMap((request, index) => parts[request](`r-${index + 1}`)),
  );

  const facts = {
    ...ctx.facts,
    requestLimit: null,
    settings: { ...ctx.facts.settings, unansweredLimit: 3 },
  };

  expect(pickStep(records, facts)).toStrictEqual(row.step);
});

test.each([
  { cuts: 2, step: { kind: 'request', turnID: 't-1', cutBy: null } },
  {
    cuts: 3,
    step: {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 2 } },
    },
  },
])(
  'it lets the first restart cut go free on a thread with a run, and counts each later one, at $cuts cuts',
  (row) => {
    const ctx = setupTest();
    const requestIDs = Array.from({ length: row.cuts }, (_, index) => `r-${index + 1}`);

    const records = ctx.build(
      ctx.input(),
      ...requestIDs.flatMap((requestID) => [ctx.started(requestID), ctx.cut(requestID)]),
    );

    expect(pickStep(records, { ...ctx.facts, requestLimit: null })).toStrictEqual(row.step);
  },
);

test.each([
  { isLasting: true, step: { kind: 'request', turnID: 't-1', cutBy: 'm-2' } },
  { isLasting: false, step: { kind: 'wait', untilMs: 1003, reason: 'rate_limit' } },
])(
  'it skips the retry wait for a waiting message only on a thread that is there for good, with isLasting $isLasting',
  (row) => {
    const ctx = setupTest();
    const records = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'rate_limit'));
    const atMs = records.at(-1)?.atMs ?? 0;

    const facts = {
      ...ctx.facts,
      isLasting: row.isLasting,
      newMessageID: 'm-2',
      nowMs: atMs + 1,
    };

    expect(pickStep(records, facts)).toStrictEqual(row.step);
  },
);

test('it reads the context and rebuilds the transcript before a request that a message sends early', () => {
  const ctx = setupTest(true);

  const context: RecordSpec = {
    kind: 'context',
    zone: 'UTC',
    turnID: 't-1',
    shownItems: [],
  };

  const failed = [ctx.input(), context, ctx.started(), ctx.failed('r-1', 'rate_limit')];
  const joined = ctx.build(...failed, ctx.input());
  const forgotten = ctx.build(...failed, { kind: 'cleared', reason: 'forget' }, ctx.input());
  const read = ctx.build(...failed, ctx.input(), context);
  const facts = { ...ctx.facts, isLasting: true, newMessageID: 'm-2', nowMs: 10 };

  expect([
    pickStep(joined, facts),
    pickStep(forgotten, facts),
    pickStep(read, facts),
  ]).toStrictEqual([
    { kind: 'context', turnID: 't-1' },
    { kind: 'renew', turnID: 't-1', reason: 'forget' },
    { kind: 'request', turnID: 't-1', cutBy: 'm-2' },
  ]);
});

test('it rebuilds the transcript once for a request refused for its size, and fails the turn when the next one is refused too, at the request limit or not', () => {
  const ctx = setupTest();
  const first = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'overflow'));

  const again = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
  );

  expect([
    pickStep(first, ctx.facts),
    pickStep(again, ctx.facts),
    pickStep(again, { ...ctx.facts, requestLimit: 2 }),
  ]).toStrictEqual([
    { kind: 'renew', turnID: 't-1', reason: 'overflow' },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 1000 } },
    },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 1000 } },
    },
  ]);
});

test('it fails the turn when a cut came between the rebuild and the refusal for size, and rebuilds again when a passing failure did', () => {
  const ctx = setupTest();

  const build = (between: RecordSpec) =>
    ctx.build(
      ctx.input(),
      ctx.started(),
      ctx.failed('r-1', 'overflow'),
      ctx.renewed('overflow'),
      ctx.started('r-2'),
      between,
      ctx.started('r-3'),
      ctx.failed('r-3', 'overflow'),
    );

  const facts = { ...ctx.facts, isLasting: true, requestLimit: null };
  const cut = build(ctx.cut('r-2'));
  const failed = build(ctx.failed('r-2', 'rate_limit'));

  expect([pickStep(cut, facts), pickStep(failed, facts)]).toStrictEqual([
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 1000 } },
    },
    { kind: 'renew', turnID: 't-1', reason: 'overflow' },
  ]);
});

test('it fails the turn with the window of the model that refused the request, when the thread has another by then', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
    {
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'r-2',
      purpose: 'turn',
      contextWindow: 500,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
    },
    ctx.failed('r-2', 'overflow'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 500 } },
  });
});

test('it rebuilds first for a forget that an older store recorded when a refusal for size waits too, then sends the request', () => {
  const ctx = setupTest();
  const refused = [ctx.input(), ctx.started(), ctx.failed('r-1', 'overflow')];
  const records = ctx.build(...refused, { kind: 'cleared', reason: 'forget' });

  const renewed = ctx.build(
    ...refused,
    { kind: 'cleared', reason: 'forget' },
    ctx.renewed('forget'),
  );

  expect([pickStep(records, ctx.facts), pickStep(renewed, ctx.facts)]).toStrictEqual([
    { kind: 'renew', turnID: 't-1', reason: 'forget' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test('it rebuilds again for a forget that an older store recorded after the rebuilt transcript was refused for its size', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
    { kind: 'cleared', reason: 'forget' },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'forget',
  });
});

test('it rebuilds in a later turn whose first request is refused on the transcript an earlier turn rebuilt', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.renewed('overflow'),
    ctx.started('r-0', 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'overflow',
  });
});

test('it waits the first retry delay after a passing failure that follows a rebuild for size', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
  );

  const atMs = records.at(-1)?.atMs ?? 0;
  const facts = { ...ctx.facts, isLasting: true, nowMs: atMs };

  expect(pickStep(records, facts)).toStrictEqual({
    kind: 'wait',
    untilMs: atMs + 1000,
    reason: 'rate_limit',
  });
});

test('it retries a passing failure until the unanswered limit, then fails the turn', () => {
  const ctx = setupTest();
  const once = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'rate_limit'));

  const twice = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'rate_limit'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
  );

  expect([pickStep(once, ctx.facts), pickStep(twice, ctx.facts)]).toStrictEqual([
    { kind: 'request', turnID: 't-1', cutBy: null },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 2 } },
    },
  ]);
});

test('it compacts at a turn start from the newest answer that reported usage', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1'),
    ctx.started('r-1', 't-1'),
    ctx.answer('r-1', 800, 't-1'),
    ctx.turnEnded('t-1'),
    ctx.input('t-2'),
    ctx.started('r-2', 't-2'),
    ctx.answer('r-2', null, 't-2'),
    ctx.turnEnded('t-2'),
    ctx.input('t-3'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'compact',
    turnID: 't-3',
    contextTokens: 800,
  });
});

test('it ends the turn at the request limit', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ...['r-1', 'r-2', 'r-3'].flatMap((requestID) => [
      ctx.started(requestID),
      ctx.toolUses(requestID, [`c-${requestID}`]),
      ctx.ended(`c-${requestID}`),
    ]),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'limit' },
  });
});

test('it sends past the request limit on a thread with no request limit', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ...['r-1', 'r-2', 'r-3'].flatMap((requestID) => [
      ctx.started(requestID),
      ctx.toolUses(requestID, [`c-${requestID}`]),
      ctx.ended(`c-${requestID}`),
    ]),
  );

  expect(pickStep(records, { ...ctx.facts, requestLimit: null })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it closes each unanswered tool use of the round before it ends an interrupted turn', () => {
  const ctx = setupTest();

  const round = [
    ctx.input(),
    ctx.started(),
    ctx.toolUses(),
    {
      kind: 'tool-use-started',
      turnID: 't-1',
      toolUseID: 'c-1',
      name: 'notes.write',
    } satisfies RecordSpec,
    { kind: 'interrupt', turnID: 't-1' } satisfies RecordSpec,
  ];

  const started = ctx.build(...round);
  const unsent = ctx.build(...round, ctx.ended('c-1'));
  const stopped = ctx.build(...round, ctx.ended('c-1', 'stopped'));

  expect([
    pickStep(started, ctx.facts),
    pickStep(unsent, ctx.facts),
    pickStep(stopped, ctx.facts),
  ]).toStrictEqual([
    {
      kind: 'end-tool-use',
      turnID: 't-1',
      ref: { id: 'c-1', name: 'notes.write' },
      stop: 'interrupt',
    },
    {
      kind: 'skip-tool-use',
      turnID: 't-1',
      ref: { id: 'c-2', name: 'notes.write' },
      reason: 'interrupt',
    },
    {
      kind: 'end-tool-use',
      turnID: 't-1',
      ref: { id: 'c-1', name: 'notes.write' },
      stop: 'interrupt',
    },
  ]);
});

test('it rebuilds once for a refusal for size that follows a summary written in the same turn', () => {
  const ctx = setupTest();

  const refused = [
    ctx.input(),
    ctx.compacting('r-1'),
    { kind: 'compacted', zone: 'UTC', turnID: 't-1', requestID: 'r-1' } satisfies RecordSpec,
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
  ];

  const again = ctx.build(
    ...refused,
    ctx.renewed('overflow'),
    ctx.started('r-3'),
    ctx.failed('r-3', 'overflow'),
  );

  const once = ctx.build(...refused);

  expect([pickStep(once, ctx.facts), pickStep(again, ctx.facts)]).toStrictEqual([
    { kind: 'renew', turnID: 't-1', reason: 'overflow' },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 1000 } },
    },
  ]);
});

test('it sends the turn again after a rebuild for size', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it rebuilds again for a refusal for size when the transcript grew after the last rebuild', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.renewed('overflow'),
    ctx.started('r-1'),
    ctx.toolUses('r-1', ['c-1']),
    ctx.ended('c-1'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'overflow',
  });
});

test.each([
  { error: 'server_error', isLasting: true },
  { error: 'server_error', isLasting: false },
  { error: 'unknown', isLasting: true },
  { error: 'unknown', isLasting: false },
  { error: 'invalid_request', isLasting: true },
  { error: 'invalid_request', isLasting: false },
  { error: 'not_allowed', isLasting: true },
  { error: 'overflow', isLasting: true },
  { error: 'overflow', isLasting: false },
  { error: 'sandbox', isLasting: true },
] as const)(
  'it sends the turn at once after a compaction that failed with $error, with isLasting $isLasting, and compacts again in the next turn',
  (row) => {
    const ctx = setupTest();

    const failed = [
      ctx.answer('r-0', 900, 't-0'),
      ctx.turnEnded('t-0'),
      ctx.input(),
      ctx.compacting('r-1'),
      ctx.failed('r-1', row.error, 'compaction'),
    ];

    const records = ctx.build(...failed);

    const later = ctx.build(
      ...failed,
      ctx.started('r-2'),
      ctx.answer('r-2', 910),
      ctx.turnEnded(),
      ctx.input('t-2'),
    );

    const facts = {
      ...ctx.facts,
      isLasting: row.isLasting,
      nowMs: records.at(-1)?.atMs ?? 0,
      settings: { ...ctx.facts.settings, unansweredLimit: 1 },
    };

    expect([pickStep(records, facts), pickStep(later, facts)]).toStrictEqual([
      { kind: 'request', turnID: 't-1', cutBy: null },
      { kind: 'compact', turnID: 't-2', contextTokens: 910 },
    ]);
  },
);

test.each([
  { rebuilt: false, step: { kind: 'renew', turnID: 't-2', reason: 'compaction-failed' } },
  { rebuilt: true, step: { kind: 'request', turnID: 't-2', cutBy: null } },
])('it counts failures on the current transcript when rebuilt is $rebuilt', (row) => {
  const ctx = setupTest();
  const facts = { ...ctx.facts, settings: { ...ctx.facts.settings, compactionFailureLimit: 2 } };

  const records = ctx.build(
    ctx.input(),
    ctx.compacting('r-1'),
    ctx.failed('r-1', 'unknown', 'compaction'),
    ctx.turnEnded(),
    ...(row.rebuilt ? [ctx.renewed('model')] : []),
    ctx.input('t-2'),
    ctx.compacting('r-2', 't-2'),
    ctx.failed('r-2', 'unknown', 'compaction', 't-2'),
  );

  expect(pickStep(records, facts)).toStrictEqual(row.step);
});

test('it gets a fresh retry after the model made progress since the last output limit', () => {
  const ctx = setupTest();
  const capped = (id: string) => ({ ...ctx.failed(id, 'unknown'), stop: 'output_cap' as const });

  const records = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    capped('r-1'),
    ctx.renewed('output-cap'),
    ctx.started('r-2'),
    ctx.toolUses('r-2', ['c-1']),
    ctx.ended('c-1'),
    ctx.started('r-3'),
    capped('r-3'),
  );

  expect(pickStep(records, { ...ctx.facts, requestLimit: null })).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'output-cap',
  });
});

test('it asks for the summary again after a refused key, and counts no try', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.answer('r-0', 900, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
    ctx.compacting('r-1'),
    ctx.failed('r-1', 'auth', 'compaction'),
  );

  const facts = {
    ...ctx.facts,
    requestLimit: 1,
    settings: { ...ctx.facts.settings, unansweredLimit: 1 },
  };

  expect(pickStep(records, facts)).toStrictEqual({
    kind: 'compact',
    turnID: 't-1',
    contextTokens: 900,
  });
});

test('it compacts again after a cut compaction, and counts the cut among the unanswered requests', () => {
  const ctx = setupTest();

  const once = [
    ctx.answer('r-0', 900, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
    ctx.compacting('r-1'),
    ctx.cut('r-1', 'compaction'),
  ];

  const cutOnce = ctx.build(...once);
  const cutTwice = ctx.build(...once, ctx.compacting('r-2'), ctx.cut('r-2', 'compaction'));
  const facts = { ...ctx.facts, isLasting: true };

  expect([pickStep(cutOnce, facts), pickStep(cutTwice, facts)]).toStrictEqual([
    { kind: 'compact', turnID: 't-1', contextTokens: 900 },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 2 } },
    },
  ]);
});

test('it waits out the retry delay before it sends again', () => {
  const ctx = setupTest();
  const failedAt = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'rate_limit'));
  const atMs = failedAt.at(-1)?.atMs ?? 0;

  expect([
    pickStep(failedAt, { ...ctx.facts, nowMs: atMs + 999 }),
    pickStep(failedAt, { ...ctx.facts, nowMs: atMs + 1000 }),
  ]).toStrictEqual([
    { kind: 'wait', untilMs: atMs + 1000, reason: 'rate_limit' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test.each([
  {
    title: 'the same delay on a thread with a run',
    isLasting: false,
    waitMs: 1000,
  },
  {
    title: 'a doubled delay, up to the longest wait, on a thread that is there for good',
    isLasting: true,
    waitMs: 1500,
  },
])('it waits $title after a second failure in a row', (row) => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'rate_limit'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
  );

  const atMs = records.at(-1)?.atMs ?? 0;

  const facts = {
    ...ctx.facts,
    isLasting: row.isLasting,
    settings: { ...ctx.facts.settings, unansweredLimit: 3 },
  };

  expect([
    pickStep(records, { ...facts, nowMs: atMs + row.waitMs - 1 }),
    pickStep(records, { ...facts, nowMs: atMs + row.waitMs }),
  ]).toStrictEqual([
    { kind: 'wait', untilMs: atMs + row.waitMs, reason: 'rate_limit' },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test('it retries a passing failure past the unanswered limit on a thread that is there for good', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'rate_limit'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
    ctx.started('r-3'),
    ctx.failed('r-3', 'rate_limit'),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true, requestLimit: null })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test.each([{ error: 'sandbox' }, { error: 'out_of_memory' }] as const)(
  'it fails the turn of a thread that is there for good once a restart or $error cut the limit of requests in a row',
  (row) => {
    const ctx = setupTest();

    const records = ctx.build(
      ctx.input(),
      ctx.started(),
      ctx.cut('r-1'),
      ctx.started('r-2'),
      ctx.failed('r-2', row.error),
    );

    expect(pickStep(records, { ...ctx.facts, isLasting: true, requestLimit: null })).toStrictEqual({
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'unanswered', count: 2 } },
    });
  },
);

test('it counts cut requests anew after a passing failure on a thread that is there for good', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.cut('r-1'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
    ctx.started('r-3'),
    ctx.cut('r-3'),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true, requestLimit: null })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it renews a transcript that an import cleared before the next request', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input(), { kind: 'cleared', reason: 'import' });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'import',
  });
});

test('it sends the request once a renewal follows the clear', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    { kind: 'cleared', reason: 'import' },
    {
      kind: 'renewed',
      zone: 'UTC',
      reason: 'import',
      afterMessageID: null,
    },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it renews again after a later clear', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { kind: 'renewed', zone: 'UTC', reason: 'import', afterMessageID: null },
    ctx.input(),
    { kind: 'cleared', reason: 'import' },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'import',
  });
});

test('it renews when the transcript input itself was erased', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.turnEnded('t-0'), ctx.input());

  Object.assign(records[1] ?? {}, { erased: true });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'forget',
  });
});

test("it renews when an earlier turn's answer in the transcript was erased", () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 100, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  Object.assign(records[2] ?? {}, { erased: true });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'forget',
  });
});

test('it sends the request when the only erased record sits before the newest summary', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.turnEnded('t-0'),
    { kind: 'compacted', zone: null, turnID: null, requestID: null },
    ctx.input(),
  );

  Object.assign(records[0] ?? {}, { erased: true });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it renews again when the renewal record itself was erased', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { kind: 'renewed', zone: 'UTC', reason: 'forget', afterMessageID: null },
    ctx.input(),
  );

  Object.assign(records[0] ?? {}, { erased: true });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'renew',
    turnID: 't-1',
    reason: 'forget',
  });
});

test('it sends a heads-up before the first request of a turn once the context passes the heads-up share', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 750, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true })).toStrictEqual({
    kind: 'heads-up',
    turnID: 't-1',
    tokensLeft: 50,
  });
});

test('it sends the request after the heads-up, and no second heads-up in a later turn', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 750, 't-0'),
    { kind: 'heads-up', zone: 'UTC', turnID: 't-0' },
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it sends no heads-up on a thread that works for a run', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 750, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: false })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it gives no heads-up for a turn that ended past the threshold, which compacts at once', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 800, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true })).toStrictEqual({
    kind: 'compact',
    turnID: 't-1',
    contextTokens: 800,
  });
});

test('it sends no heads-up below the heads-up share', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-0'),
    ctx.started('r-0', 't-0'),
    ctx.answer('r-0', 699, 't-0'),
    ctx.turnEnded('t-0'),
    ctx.input(),
  );

  expect(pickStep(records, { ...ctx.facts, isLasting: true })).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
    cutBy: null,
  });
});

test('it answers the tool uses of an open round before it renews', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started('r-1'), ctx.toolUses('r-1', ['c-1']), {
    kind: 'cleared',
    reason: 'import',
  });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'tool-use',
    turnID: 't-1',
    ref: { id: 'c-1', name: 'notes.write' },
  });
});

test('it reads no context for a turn that only woke, and reads it for a wake beside a message', () => {
  const ctx = setupTest(true);
  const woke = ctx.build(ctx.wake());
  const mixed = ctx.build(ctx.wake(), ctx.input());

  expect([pickStep(woke, ctx.facts), pickStep(mixed, ctx.facts)]).toStrictEqual([
    { kind: 'request', turnID: 't-1', cutBy: null },
    { kind: 'context', turnID: 't-1' },
  ]);
});

test('it ends the turn silently once a tool use that ends it has ended, and sends the next request after any other', () => {
  const ctx = setupTest();

  const silent = ctx.build(
    ctx.wake(),
    ctx.started(),
    ctx.toolUses('r-1', ['c-1']),
    ctx.endedSilently('c-1'),
  );

  const other = ctx.build(
    ctx.wake(),
    ctx.started(),
    ctx.toolUses('r-1', ['c-1']),
    ctx.ended('c-1'),
  );

  expect([pickStep(silent, ctx.facts), pickStep(other, ctx.facts)]).toStrictEqual([
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'finished', silent: true } },
    { kind: 'request', turnID: 't-1', cutBy: null },
  ]);
});

test("it skips the tool uses of an answer the thread's limit stopped, then ends the turn at the limit", () => {
  const ctx = setupTest();
  const limited: RecordSpec = { kind: 'limited', turnID: 't-1', requestID: 'r-1' };
  const open = ctx.build(ctx.input(), ctx.started('r-1'), ctx.toolUses('r-1', ['c-1']), limited);

  const closed = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    ctx.toolUses('r-1', ['c-1']),
    limited,
    ctx.ended('c-1'),
  );

  expect([pickStep(open, ctx.facts), pickStep(closed, ctx.facts)]).toStrictEqual([
    {
      kind: 'skip-tool-use',
      turnID: 't-1',
      ref: { id: 'c-1', name: 'notes.write' },
      reason: 'limit',
    },
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'limit' } },
  ]);
});

test('it ends the turn at the limit in place of a retry after a failed request', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started('r-1'), ctx.failed('r-1', 'rate_limit'), {
    kind: 'limited',
    turnID: 't-1',
    requestID: 'r-1',
  });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'limit' },
  });
});

test('it ends the turn for the second refusal for size when that request reached the limit too, unless an older store recorded a forget, or an interrupt came', () => {
  const ctx = setupTest();

  const refused = [
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    ctx.renewed('overflow'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
    { kind: 'limited', turnID: 't-1', requestID: 'r-2' } satisfies RecordSpec,
  ];

  const again = ctx.build(...refused);
  const forgotten = ctx.build(...refused, { kind: 'cleared', reason: 'forget' });
  const interrupted = ctx.build(...refused, { kind: 'interrupt', turnID: 't-1' });

  expect(
    [again, forgotten, interrupted].map((records) => pickStep(records, ctx.facts)),
  ).toStrictEqual([
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-rebuild', contextWindow: 1000 } },
    },
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'limit' } },
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'interrupted' } },
  ]);
});

test('it ends a turn that the owner interrupted and the limit stopped as interrupted', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started('r-1'),
    ctx.failed('r-1', 'rate_limit'),
    { kind: 'limited', turnID: 't-1', requestID: 'r-1' },
    { kind: 'interrupt', turnID: 't-1' },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'interrupted' },
  });
});

test.each([
  {
    title: 'ends a turn opened under another scope as interrupted',
    scopeID: 'run-2',
    kind: 'end-turn',
  },
  { title: 'goes on with a turn opened under the same scope', scopeID: 'run-1', kind: 'request' },
])('it $title', (row) => {
  const ctx = setupTest();

  const records = ctx.build({
    kind: 'input',
    zone: 'UTC',
    turnID: 't-1',
    wake: false,
    messageID: 'm-1',
    source: ctx.source,
    sentAtMs: 1,
    scopeID: 'run-1',
  });

  expect(pickStep(records, { ...ctx.facts, scopeID: row.scopeID }).kind).toBe(row.kind);
});

test.each([
  { newMessageID: 'm-2', step: { kind: 'wait', untilMs: 1505, reason: 'rate_limit' } },
  { newMessageID: 'm-3', step: { kind: 'request', turnID: 't-1', cutBy: 'm-3' } },
])(
  'it lets each new message cut a retry wait only once on a thread that is there for good, with $newMessageID waiting',
  (row) => {
    const ctx = setupTest();

    const records = ctx.build(
      ctx.input(),
      ctx.started(),
      ctx.failed('r-1', 'rate_limit'),
      {
        kind: 'request-started',
        turnID: 't-1',
        requestID: 'r-2',
        purpose: 'turn',
        contextWindow: 1000,
        choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
        cutBy: 'm-2',
      },
      ctx.failed('r-2', 'rate_limit'),
    );

    const atMs = records.at(-1)?.atMs ?? 0;

    const facts = {
      ...ctx.facts,
      isLasting: true,
      requestLimit: null,
      settings: { ...ctx.facts.settings, unansweredLimit: 3 },
      newMessageID: row.newMessageID,
      nowMs: atMs + 1,
    };

    expect(pickStep(records, facts)).toStrictEqual(row.step);
  },
);

test('it ends a turn opened under no scope once the thread works for a run', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input());

  expect(pickStep(records, { ...ctx.facts, scopeID: 'run-1' }).kind).toBe('end-turn');
});
