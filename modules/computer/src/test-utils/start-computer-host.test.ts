import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startComputerHost } from './start-computer-host.ts';

async function setupTest() {
  const exits: boolean[] = [];

  const host = await startComputerHost({
    wrapStream: (stream) => {
      void stream.exit.then(() => exits.push(host.store.readBytes().length > 0));

      return stream;
    },
  });

  return { host, exits };
}

test('it closes the guest streams while the store is still open', async () => {
  const ctx = await setupTest();

  await ctx.host.openPage();

  const connections = ctx.host.desktop.connections;
  const exits = ctx.exits;

  invariant(connections.size > 0, 'the guest connected');

  onTestFinished(() => {
    expect({ open: connections.size, exits }).toStrictEqual({ open: 0, exits: [true] });
  });
});
