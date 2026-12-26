import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { pickCurrentTranscript } from './pick-current-transcript.ts';

function setupTest() {
  return {
    fresh: (seq: number): LoopRecord => ({
      seq,
      eventID: `e-${String(seq)}`,
      atMs: seq,
      erased: false,
      kind: 'cleared',
      reason: 'fresh',
    }),
    input: (seq: number, turnID: string): LoopRecord => ({
      seq,
      eventID: `e-${String(seq)}`,
      atMs: seq,
      erased: false,
      kind: 'input',
      turnID,
      wake: true,
      key: turnID,
    }),
    end: (seq: number, turnID: string): LoopRecord => ({
      seq,
      eventID: `e-${String(seq)}`,
      atMs: seq,
      erased: false,
      kind: 'turn-ended',
      turnID,
      outcome: 'finished',
      silent: false,
      omitted: false,
    }),
  };
}

test('it keeps an open turn in the transcript it began in when the thread starts afresh again', () => {
  const ctx = setupTest();

  const picked = pickCurrentTranscript([
    ctx.input(1, 'old'),
    ctx.end(2, 'old'),
    ctx.fresh(3),
    ctx.input(4, 'open'),
    ctx.fresh(5),
    ctx.fresh(6),
  ]);

  expect(picked.map((record) => record.seq)).toStrictEqual([3, 4, 5, 6]);
});

test('it leaves out a turn that a fresh start came during, once the next turn is open', () => {
  const ctx = setupTest();

  const picked = pickCurrentTranscript([
    ctx.input(1, 'old'),
    ctx.fresh(2),
    ctx.end(3, 'old'),
    ctx.input(4, 'open'),
    ctx.fresh(5),
  ]);

  expect(picked.map((record) => record.seq)).toStrictEqual([2, 4, 5]);
});

test('it gives every record while the turn that the first fresh start came during is open', () => {
  const ctx = setupTest();
  const records = [ctx.input(1, 'open'), ctx.fresh(2)];

  expect(pickCurrentTranscript(records)).toStrictEqual(records);
});
