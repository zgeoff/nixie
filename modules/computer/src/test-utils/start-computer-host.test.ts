import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startComputerHost } from './start-computer-host.ts';

async function setupTest() {
  const exits: Promise<string>[] = [];

  const host = await startComputerHost({
    wrapStream: (stream) => {
      // A stopped host refuses a new action even while the test database is still open.
      exits.push(
        stream.exit.then(async () => {
          const read = await host.user.act('computer.read', {});

          return read.kind;
        }),
      );

      return stream;
    },
  });

  return { host, exits };
}

test('it closes the guest streams while the host still accepts actions', async () => {
  const ctx = await setupTest();

  await ctx.host.openPage();

  const connections = ctx.host.desktop.connections;
  const exits = ctx.exits;

  invariant(connections.size > 0, 'the guest connected');

  onTestFinished(async () => {
    invariant(connections.size === 0, 'the guest disconnected');

    const results = await Promise.all(exits);

    expect(results).toStrictEqual(['done']);
  });
});
