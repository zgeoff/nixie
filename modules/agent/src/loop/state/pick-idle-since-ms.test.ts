import { expect, test } from 'bun:test';
import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import type { LoopRecord } from './types.ts';

type RecordSpec = LoopRecord extends infer Item
  ? Item extends LoopRecord
    ? Omit<Item, 'seq' | 'eventID' | 'erased'>
    : never
  : never;

function setupTest() {
  const source = { type: 'chat.message', id: 'm-1' };

  return {
    build: (...specs: readonly RecordSpec[]): LoopRecord[] =>
      specs.map((spec, index) =>
        Object.assign(spec, { seq: index + 1, eventID: `e-${index + 1}`, erased: false }),
      ),
    input: (turnID: string, atMs: number): RecordSpec => ({
      kind: 'input',
      zone: 'UTC',
      turnID,
      wake: false,
      messageID: `m-${turnID}`,
      source,
      sentAtMs: atMs,
      atMs,
    }),
    wakeInput: (turnID: string, atMs: number): RecordSpec => ({
      kind: 'input',
      turnID,
      wake: true,
      key: `clock-${turnID}`,
      atMs,
    }),
    ended: (turnID: string, outcome: 'finished' | 'failed', atMs: number): RecordSpec => ({
      kind: 'turn-ended',
      turnID,
      outcome,
      silent: false,
      omitted: false,
      atMs,
    }),
  };
}

test('it gives no idle time before the first turn', () => {
  const ctx = setupTest();

  expect(pickIdleSinceMs(ctx.build())).toBeNull();
});

test('it gives the end of the last turn once the thread is idle', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1', 1000),
    ctx.ended('t-1', 'finished', 2000),
    ctx.input('t-2', 3000),
    ctx.ended('t-2', 'finished', 4000),
  );

  expect(pickIdleSinceMs(records)).toBe(4000);
});

test('it gives no idle time while a turn is open', () => {
  const ctx = setupTest();

  const records = ctx.build(
    ctx.input('t-1', 1000),
    ctx.ended('t-1', 'finished', 2000),
    ctx.input('t-2', 3000),
  );

  expect(pickIdleSinceMs(records)).toBeNull();
});

test('it gives no idle time while a wake waits', () => {
  const ctx = setupTest();

  const records = ctx.build(ctx.input('t-1', 1000), ctx.ended('t-1', 'finished', 2000), {
    kind: 'wake',
    key: 'clock-2000',
    atMs: 3000,
  });

  expect(pickIdleSinceMs(records)).toBeNull();
});

test('it gives no idle time after a woken turn that failed, until another turn ends', () => {
  const ctx = setupTest();

  const failed = [
    ctx.input('t-1', 1000),
    ctx.ended('t-1', 'finished', 2000),
    ctx.wakeInput('t-2', 3000),
    ctx.ended('t-2', 'failed', 4000),
  ];

  const later = [...failed, ctx.input('t-3', 5000), ctx.ended('t-3', 'finished', 6000)];

  expect([
    pickIdleSinceMs(ctx.build(...failed)),
    pickIdleSinceMs(ctx.build(...later)),
  ]).toStrictEqual([null, 6000]);
});

test("it gives the end of a failed turn that answered the owner's message", () => {
  const ctx = setupTest();
  const records = ctx.build(ctx.input('t-1', 1000), ctx.ended('t-1', 'failed', 2000));

  expect(pickIdleSinceMs(records)).toBe(2000);
});
