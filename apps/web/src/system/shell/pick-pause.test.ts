import { expect, test } from 'bun:test';
import { pickPause } from './pick-pause.ts';

test.each([
  { name: 'nothing', holds: [], expected: null },
  {
    name: 'only a hold on one thread',
    holds: [{ subject: { type: 'loop.thread', id: 'chat' }, reason: 'kernel.paused', sinceMs: 5 }],
    expected: null,
  },
  {
    name: 'your pause',
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 5,
      },
    ],
    expected: { by: 'you', sinceMs: 5, canResume: true },
  },
  {
    name: 'a restore over your earlier pause',
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 5,
      },
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.restored',
        sinceMs: 9,
      },
    ],
    expected: { by: 'a restore', sinceMs: 5, canResume: true },
  },
  {
    name: "a feature's limit alone",
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'wallet.limit',
        sinceMs: 7,
      },
    ],
    expected: { by: 'a limit', sinceMs: 7, canResume: false },
  },
])('it reads the pause of all of nixie from $name', (row) => {
  expect(pickPause(row.holds)).toStrictEqual(row.expected);
});
