import { expect, test } from 'bun:test';
import { manualClock, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { createMCP } from './create-mcp.ts';

async function setupTest() {
  const vault = secrets.create({ alsoKnown: new Set() });
  const clock = manualClock(0);

  const testHost = await startTestHost({
    features: [createMCP({ usableBy: ['owner'], clock }).feature],
    services: [vault],
    network: withSecrets(
      {
        localOrigins: new Set<string>(),

        // The slow server sends no reply until the request is given up. Any other lists one tool.
        fetch: (_pass, url, init) => {
          if (url === 'https://slow.example/mcp') {
            return new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(new Error('given up'));
              });
            });
          }

          const tools = [{ name: 'dig', inputSchema: { type: 'object' } }];
          const reply = Response.json({ jsonrpc: '2.0', id: 1, result: { tools } });

          return Promise.resolve(reply);
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      vault.unsealing,
    ),
  });

  return {
    clock,
    listTools: () => [...testHost.host.effects().keys()].filter((name) => name.endsWith('.dig')),
    runLister: () => testHost.runWorker('mcp.list-tools'),
    connect: (server: string) =>
      testHost.capability().act('mcp.connect', {
        server,
        url: `https://${server}.example/mcp`,
        key: 'pear-pear-pear-pear',
      }),
  };
}

test('it gives up on a server that takes over 10 seconds to list its tools, and lists the next', async () => {
  const ctx = await setupTest();

  await ctx.connect('slow');
  await ctx.connect('ready');

  const round = ctx.runLister();

  await waitForQuiet();

  ctx.clock.advance(10_000);

  await expect(round).rejects.toThrow('given up');

  expect(ctx.listTools()).toStrictEqual(['ready.dig']);
});
