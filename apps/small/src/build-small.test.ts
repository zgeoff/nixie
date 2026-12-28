import { expect, test } from 'bun:test';
import { countCalls, createTestIDs, manualClock, readOutside } from '@heynixie/kernel/test-utils';
import { buildSmall } from './build-small.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';

function setupTest() {
  return {
    build: () =>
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
      ),
  };
}

test('it builds the distribution with no file, process or network', () => {
  const ctx = setupTest();
  const before = readOutside();

  const calls = countCalls(() => {
    ctx.build();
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

test('it lets nobody open another thread, read one or write in one', () => {
  const ctx = setupTest();
  const capabilities = ctx.build().capabilities;

  const allowed = [
    ...capabilities.for('you'),
    ...capabilities.for('host'),
    ...capabilities.for('sign-in'),
    ...capabilities.forKind('conversation'),
  ];

  expect({
    chat: allowed.filter((name) => name === 'conversation.post'),
    threads: allowed.filter((name) =>
      [
        'conversation.create',
        'conversation.send',
        'conversation.history',
        'conversation.find',
        'conversation.stop-check',
        'conversation.change-model',
      ].includes(name),
    ),
  }).toStrictEqual({ chat: ['conversation.post'], threads: [] });
});
