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

  expect({ ...after, calls }).toStrictEqual({ ...before, calls: 0 });
});
