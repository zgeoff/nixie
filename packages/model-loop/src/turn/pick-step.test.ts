import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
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
      maxRequestsPerTurn: 3,
      unansweredLimit: 2,
      retryDelayMs: 1000,
    },
    hasContext,
    nowMs: 1_000_000,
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
      turnID,
      wake: false,
      messageID: 'm-1',
      source,
    }),
    wake: (turnID = 't-1'): RecordSpec => ({ kind: 'input', turnID, wake: true, key: 'clock-1' }),
    started: (requestID = 'r-1', turnID = 't-1'): RecordSpec => ({
      kind: 'request-started',
      turnID,
      requestID,
      purpose: 'turn',
    }),
    answer: (requestID: string, contextTokens: number | null, turnID = 't-1'): RecordSpec => ({
      kind: 'message',
      turnID,
      requestID,
      stop: 'end',
      calls: [],
      contextTokens,
      reply: null,
    }),
    calls: (requestID = 'r-1', ids: readonly string[] = ['c-1', 'c-2']): RecordSpec => ({
      kind: 'message',
      turnID: 't-1',
      requestID,
      stop: 'calls',
      calls: ids.map((id) => ({ id, name: 'notes.write' })),
      contextTokens: 100,
      reply: null,
    }),
    ended: (callID: string, outcome: 'done' | 'stopped' = 'done'): RecordSpec => ({
      kind: 'call-ended',
      turnID: 't-1',
      callID,
      outcome,
      sources: [],
      holdID: null,
      isPrivate: false,
      isUntraced: false,
      endsTurn: false,
    }),
    endedSilently: (callID: string): RecordSpec => ({
      kind: 'call-ended',
      turnID: 't-1',
      callID,
      outcome: 'done',
      sources: [],
      holdID: null,
      isPrivate: false,
      isUntraced: false,
      endsTurn: true,
    }),
    failed: (requestID: string, error: 'rate_limit' | 'auth' | 'overflow'): RecordSpec => ({
      kind: 'request-ended',
      turnID: 't-1',
      requestID,
      purpose: 'turn',
      outcome: 'failed',
      error,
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

test('it sends the first request of a turn that holds a new message', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input());

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'request',
    turnID: 't-1',
  });
});

test('it reads the context once before the first request when a reader is wired', () => {
  const ctx = setupTest(true);
  const fresh = ctx.build(ctx.input());
  const read = ctx.build(ctx.input(), { kind: 'context', turnID: 't-1', sources: [] });

  expect([pickStep(fresh, ctx.facts), pickStep(read, ctx.facts)]).toStrictEqual([
    { kind: 'context', turnID: 't-1' },
    { kind: 'request', turnID: 't-1' },
  ]);
});

test('it ends a request a killed pass left open as interrupted before anything else', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input(), ctx.started());

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'close-request',
    turnID: 't-1',
    requestID: 'r-1',
    purpose: 'turn',
  });
});

test("it runs an answer's calls in order and sends the next request once each has a result", () => {
  const ctx = setupTest();
  const round = [ctx.input(), ctx.started(), ctx.calls()];
  const none = ctx.build(...round);
  const first = ctx.build(...round, ctx.ended('c-1'));
  const both = ctx.build(...round, ctx.ended('c-1'), ctx.ended('c-2'));

  expect([
    pickStep(none, ctx.facts),
    pickStep(first, ctx.facts),
    pickStep(both, ctx.facts),
  ]).toMatchObject([
    { kind: 'call', call: { id: 'c-1' } },
    { kind: 'call', call: { id: 'c-2' } },
    { kind: 'request', turnID: 't-1' },
  ]);
});

test('it never sends again a call whose intent has no result, and gives it an unknown end', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started(), ctx.calls(), {
    kind: 'call-started',
    turnID: 't-1',
    callID: 'c-1',
    operation: 'notes.write',
  });

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'end-call', call: { id: 'c-1' } });
});

test('it sends again a call that core stopped before it ran', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.calls(),
    { kind: 'call-started', turnID: 't-1', callID: 'c-1', operation: 'notes.write' },
    ctx.ended('c-1', 'stopped'),
  );

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'call', call: { id: 'c-1' } });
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

  expect(pickStep(records, ctx.facts)).toStrictEqual({ kind: 'request', turnID: 't-2' });
});

test('it fails the turn at once on a refused credential', () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'auth'));

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'failed', reason: { kind: 'model', error: 'auth' } },
  });
});

test('it compacts once for an overflow, and fails the turn when the request after it overflows', () => {
  const ctx = setupTest();
  const first = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'overflow'));

  const again = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    { kind: 'request-started', turnID: 't-1', requestID: 'r-2', purpose: 'compaction' },
    { kind: 'compacted', turnID: 't-1', requestID: 'r-2', covers: [ctx.source], unlinked: false },
    ctx.started('r-3'),
    ctx.failed('r-3', 'overflow'),
  );

  expect([pickStep(first, ctx.facts), pickStep(again, ctx.facts)]).toStrictEqual([
    { kind: 'compact', turnID: 't-1', contextTokens: null },
    {
      kind: 'end-turn',
      turnID: 't-1',
      end: { outcome: 'failed', reason: { kind: 'overflow-after-compaction' } },
    },
  ]);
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
    { kind: 'request', turnID: 't-1' },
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
      ctx.calls(requestID, [`c-${requestID}`]),
      ctx.ended(`c-${requestID}`),
    ]),
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'end-turn',
    turnID: 't-1',
    end: { outcome: 'limit' },
  });
});

test('it closes each unanswered call of the round before it ends an interrupted turn', () => {
  const ctx = setupTest();

  const round = [
    ctx.input(),
    ctx.started(),
    ctx.calls(),
    {
      kind: 'call-started',
      turnID: 't-1',
      callID: 'c-1',
      operation: 'notes.write',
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
  ]).toMatchObject([
    { kind: 'end-call', call: { id: 'c-1' } },
    { kind: 'skip-call', call: { id: 'c-2' } },
    { kind: 'skip-call', call: { id: 'c-1' } },
  ]);
});

test('it sends the turn again after a compaction that an overflow asked for', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'overflow'),
    { kind: 'request-started', turnID: 't-1', requestID: 'r-2', purpose: 'compaction' },
    { kind: 'compacted', turnID: 't-1', requestID: 'r-2', covers: [ctx.source], unlinked: false },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({ kind: 'request', turnID: 't-1' });
});

test('it compacts again for an overflow when the transcript grew after the last compaction', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    { kind: 'request-started', turnID: 't-1', requestID: 'r-0', purpose: 'compaction' },
    { kind: 'compacted', turnID: 't-1', requestID: 'r-0', covers: [ctx.source], unlinked: false },
    ctx.started('r-1'),
    ctx.calls('r-1', ['c-1']),
    ctx.ended('c-1'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'overflow'),
  );

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'compact', turnID: 't-1' });
});

test('it tries a compaction again after a passing failure', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.answer('r-0', 900),
    ctx.turnEnded(),
    ctx.input('t-2'),
    { kind: 'request-started', turnID: 't-2', requestID: 'r-1', purpose: 'compaction' },
    {
      kind: 'request-ended',
      turnID: 't-2',
      requestID: 'r-1',
      purpose: 'compaction',
      outcome: 'failed',
      error: 'server_error',
    },
  );

  expect(pickStep(records, ctx.facts)).toMatchObject({ kind: 'compact', turnID: 't-2' });
});

test('it waits out the retry delay, doubled for each failure in a row, before it sends again', () => {
  const ctx = setupTest();
  const failedAt = ctx.build(ctx.input(), ctx.started(), ctx.failed('r-1', 'rate_limit'));
  const atMs = failedAt.at(-1)?.atMs ?? 0;

  expect([
    pickStep(failedAt, { ...ctx.facts, nowMs: atMs + 999 }),
    pickStep(failedAt, { ...ctx.facts, nowMs: atMs + 1000 }),
  ]).toStrictEqual([{ kind: 'wait' }, { kind: 'request', turnID: 't-1' }]);
});

test('it doubles the retry delay after a second failure in a row', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    ctx.started(),
    ctx.failed('r-1', 'rate_limit'),
    ctx.started('r-2'),
    ctx.failed('r-2', 'rate_limit'),
  );

  const atMs = records.at(-1)?.atMs ?? 0;
  const facts = { ...ctx.facts, settings: { ...ctx.facts.settings, unansweredLimit: 3 } };

  expect([
    pickStep(records, { ...facts, nowMs: atMs + 1999 }),
    pickStep(records, { ...facts, nowMs: atMs + 2000 }),
  ]).toStrictEqual([{ kind: 'wait' }, { kind: 'request', turnID: 't-1' }]);
});

test('it renews a transcript that a forget cleared before the next request', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), {
    kind: 'cleared',
    reason: 'forget',
    forgetSeq: 1,
    untracedSummaries: 0,
  });

  expect(pickStep(records, ctx.facts)).toStrictEqual({ kind: 'renew', turnID: 't-1' });
});

test('it sends the request once a renewal follows the clear', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input(),
    { kind: 'cleared', reason: 'forget', forgetSeq: 1, untracedSummaries: 0 },
    {
      kind: 'renewed',
      reason: 'forget',
      afterMessageID: null,
      sources: [ctx.source],
      untracedSummaries: 0,
    },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({ kind: 'request', turnID: 't-1' });
});

test('it renews again after a later clear', () => {
  const ctx = setupTest();

  const records = ctx.build(
    { kind: 'renewed', reason: 'import', afterMessageID: null, sources: [], untracedSummaries: 0 },
    ctx.input(),
    { kind: 'cleared', reason: 'forget', forgetSeq: 2, untracedSummaries: 0 },
  );

  expect(pickStep(records, ctx.facts)).toStrictEqual({ kind: 'renew', turnID: 't-1' });
});

test('it answers the calls of an open round before it renews', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input(), ctx.started('r-1'), ctx.calls('r-1', ['c-1']), {
    kind: 'cleared',
    reason: 'forget',
    forgetSeq: 3,
    untracedSummaries: 0,
  });

  expect(pickStep(records, ctx.facts)).toStrictEqual({
    kind: 'call',
    turnID: 't-1',
    call: { id: 'c-1', name: 'notes.write' },
  });
});

test('it reads no context for a turn that only woke, and reads it for a wake beside a message', () => {
  const ctx = setupTest(true);
  const woke = ctx.build(ctx.wake());
  const mixed = ctx.build(ctx.wake(), ctx.input());

  expect([pickStep(woke, ctx.facts), pickStep(mixed, ctx.facts)]).toStrictEqual([
    { kind: 'request', turnID: 't-1' },
    { kind: 'context', turnID: 't-1' },
  ]);
});

test('it ends the turn silently once a call that ends it has ended, and sends the next request after any other', () => {
  const ctx = setupTest();

  const silent = ctx.build(
    ctx.wake(),
    ctx.started(),
    ctx.calls('r-1', ['c-1']),
    ctx.endedSilently('c-1'),
  );

  const other = ctx.build(ctx.wake(), ctx.started(), ctx.calls('r-1', ['c-1']), ctx.ended('c-1'));

  expect([pickStep(silent, ctx.facts), pickStep(other, ctx.facts)]).toStrictEqual([
    { kind: 'end-turn', turnID: 't-1', end: { outcome: 'finished', silent: true } },
    { kind: 'request', turnID: 't-1' },
  ]);
});
