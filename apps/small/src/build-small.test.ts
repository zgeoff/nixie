import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { buildSmall } from './build-small.ts';
import { countCalls } from './test-utils/count-calls.ts';
import { readOutside } from './test-utils/read-outside.ts';

test('it builds the distribution with no file, process or network', () => {
  const before = readOutside();

  const calls = countCalls(() => {
    buildSmall(
      {
        owner: { id: 'you', label: 'you' },
        host: { id: 'host', label: 'the host' },
        'sign-in': { id: 'sign-in', label: 'sign-in' },
      },
      { log: () => {}, clock: manualClock(0), checks: [] },
    );
  });

  const after = readOutside();

  // A file that an earlier test left open can close meanwhile, so only what opened counts.
  const opened = after.open.filter((file) => !before.open.includes(file));

  expect({ opened, children: after.children, calls }).toStrictEqual({
    opened: [],
    children: before.children,
    calls: 0,
  });
});
