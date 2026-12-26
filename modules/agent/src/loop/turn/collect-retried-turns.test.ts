import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { collectRetriedTurns } from './collect-retried-turns.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'erased'>
    : never
  : never;

function setupTest() {
  const source = { type: 'threads.message', id: 'm-1' };

  return {
    collect: (...specs: readonly RecordSpec[]) => {
      const records = specs.map((spec, index) =>
        Object.assign(spec, { seq: index + 1, eventID: `e-${index + 1}`, erased: false }),
      );

      return collectRetriedTurns(records).map((end) => end.eventID);
    },
    input: (turnID: string): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID,
      wake: false,
      messageID: `m-${turnID}`,
      source,
      sentAtMs: 0,
      atMs: 0,
    }),
    started: (turnID: string): RecordSpec => ({
      kind: 'request-started',
      turnID,
      requestID: 'r-1',
      purpose: 'turn',
      contextWindow: 1000,
      choice: { provider: 'greenhouse', model: 'greenhouse-1', effort: 'high' },
      atMs: 0,
    }),
    failed: (turnID: string, atMs: number): RecordSpec => ({
      kind: 'request-ended',
      turnID,
      requestID: 'r-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'overloaded',
      atMs,
    }),
    answered: (turnID: string): RecordSpec => ({
      kind: 'message',
      turnID,
      requestID: 'r-1',
      stop: 'end',
      toolUses: [],
      contextTokens: null,
      reply: null,
      atMs: 0,
    }),
    ended: (turnID: string): RecordSpec => ({
      kind: 'turn-ended',
      turnID,
      outcome: 'failed',
      silent: false,
      omitted: false,
      atMs: 0,
    }),
    news: (turnID: string): RecordSpec => ({
      kind: 'news',
      zone: 'UTC',
      turnID,
      version: '2.0.0',
      personaFingerprint: 'p-1',
      outageToMs: null,
      restoredCopyID: null,
      atMs: 0,
    }),
  };
}

test('it leaves out a failure that its first retry fixed', () => {
  const ctx = setupTest();

  expect(
    ctx.collect(ctx.input('t-1'), ctx.failed('t-1', 0), ctx.started('t-1'), ctx.answered('t-1')),
  ).toStrictEqual([]);
});

test('it lists each failure of a turn whose retry failed too, apart from one that nothing followed', () => {
  const ctx = setupTest();

  expect(
    ctx.collect(
      ctx.input('t-1'),
      ctx.failed('t-1', 0),
      ctx.started('t-1'),
      ctx.failed('t-1', 1),
      ctx.started('t-1'),
      ctx.failed('t-1', 2),
      ctx.ended('t-1'),
    ),
  ).toStrictEqual(['e-2', 'e-4']);
});

test('it lists the newest failure of an open turn, which tries again, and none that earlier news told of', () => {
  const ctx = setupTest();
  const failures = [ctx.failed('t-1', 0), ctx.started('t-1'), ctx.failed('t-1', 1)];

  expect([
    ctx.collect(ctx.input('t-1'), ...failures),
    ctx.collect(ctx.input('t-1'), ...failures, ctx.news('t-1'), ctx.started('t-1')),
  ]).toStrictEqual([['e-2', 'e-4'], []]);
});

test.each([
  { gapMs: 3_600_000, listed: ['e-6'] },
  { gapMs: 3_600_001, listed: [] },
])('it lists $listed when an earlier turn failed $gapMs ms before', (row) => {
  const ctx = setupTest();

  expect(
    ctx.collect(
      ctx.input('t-1'),
      ctx.failed('t-1', 0),
      ctx.started('t-1'),
      ctx.answered('t-1'),
      ctx.input('t-2'),
      ctx.failed('t-2', row.gapMs),
      ctx.started('t-2'),
      ctx.answered('t-2'),
    ),
  ).toStrictEqual([...row.listed]);
});
