import { expect, test } from 'bun:test';
import { countCalls, createTestIDs, manualClock, readOutside } from '@heynixie/kernel/test-utils';
import { buildSmall } from './build-small.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';

test('it builds the distribution with no file, process or network', () => {
  const before = readOutside();

  const calls = countCalls(() => {
    buildSmall(
      {
        owner: { id: 'you', label: 'you' },
        assistant: { id: 'assistant', label: 'the assistant' },
        host: { id: 'host', label: 'the host' },
        'sign-in': { id: 'sign-in', label: 'sign-in' },
      },
      {
        log: () => {},
        clock: manualClock(0),
        ids: createTestIDs(),
        homeZone: 'UTC',
        origin: null,
        model: null,
        network: null,
        mountedSecrets: new Set(),
        backups: null,
        checks: [],
      },
      listSmallSurfaces,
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
