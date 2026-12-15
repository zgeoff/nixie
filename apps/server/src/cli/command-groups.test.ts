import { expect, test } from 'bun:test';
import type { HostTransport } from '../types';
import { commandGroups } from './command-groups';

function setupTest() {
  const host: HostTransport = {
    resolveSocketPath: () => Promise.resolve('/unused.sock'),
    sendHostRequest: () => Promise.reject(new Error('the test sends no host request')),
  };

  return { host };
}

test('it lists the names each group returns when it loads', async () => {
  const ctx = setupTest();
  const listed = commandGroups.map((group) => [...group.names]);

  const loaded = await Promise.all(commandGroups.map((group) => group.load(ctx.host)));

  const returned = loaded.map((commands) => commands.map(([name]) => name));

  expect(returned).toStrictEqual(listed);
});

test('it lists no command name twice', () => {
  const names = commandGroups.flatMap((group) => group.names);

  expect(names).toStrictEqual([...new Set(names)]);
});
