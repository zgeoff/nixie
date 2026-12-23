import { expect, test } from 'bun:test';
import { buildSmall } from './build-small.ts';
import { readOutside } from './test-utils/read-outside.ts';

test('it builds the distribution with no file, process or network', () => {
  // Each look makes calls of its own, so the first pair gives what one look costs.
  const first = readOutside();
  const before = readOutside();

  buildSmall(
    {
      owner: { id: 'you', label: 'you' },
      host: { id: 'host', label: 'the host' },
      'sign-in': { id: 'sign-in', label: 'sign-in' },
    },
    () => {},
  );

  const after = readOutside();

  expect(after).toStrictEqual({ ...before, calls: before.calls + (before.calls - first.calls) });
});
