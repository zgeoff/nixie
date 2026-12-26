import { expect, test } from 'bun:test';
import { collectEndedWaits } from './collect-ended-waits.ts';

test.each<{ name: string; open: string[]; running: string[]; expected: string[] }>([
  { name: 'a send that ended outside the worker', open: ['s-2'], running: [], expected: ['s-1'] },
  { name: 'no send that still waits', open: ['s-1', 's-2'], running: [], expected: [] },
  { name: 'no send that runs now', open: ['s-2'], running: ['s-1'], expected: [] },
])('it collects $name', (row) => {
  const ended = collectEndedWaits(['s-1', 's-2'], {
    open: new Set(row.open),
    running: new Set(row.running),
  });

  expect(ended).toStrictEqual(row.expected);
});
