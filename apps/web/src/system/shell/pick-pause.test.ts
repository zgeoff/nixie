import { expect, test } from 'bun:test';
import { pickPause } from './pick-pause.ts';

test.each([
  { name: 'nothing', holds: [], expected: null },
  {
    name: 'only a hold on one thread',
    holds: [{ subject: { type: 'agent.thread', id: 'chat' }, reason: 'kernel.paused', sinceMs: 5 }],
    expected: null,
  },
  {
    name: 'a pause',
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 5,
      },
    ],
    expected: { isRestore: false, sinceMs: 5 },
  },
  {
    name: 'a restore over an earlier pause',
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
    expected: { isRestore: true, sinceMs: 5 },
  },
])('it reads the pause of all of nixie from $name', (row) => {
  expect(pickPause(row.holds)).toStrictEqual(row.expected);
});
