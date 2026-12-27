import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startComputerHost } from './start-computer-host.ts';

test('it closes the guest streams at the end of the test', async () => {
  const ctx = await startComputerHost();

  await ctx.openPage();

  const connections = ctx.desktop.connections;

  invariant(connections.size > 0, 'the guest connected');

  onTestFinished(() => {
    expect(connections.size).toBe(0);
  });
});
