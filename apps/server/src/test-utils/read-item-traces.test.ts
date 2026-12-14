import { expect, test } from 'bun:test';
import { systemClock } from '@heynixie/clock';
import invariant from 'tiny-invariant';
import { createTestClient } from './create-test-client';
import { readItemTraces } from './read-item-traces';
import { sendClientMessage } from './send-client-message';
import { startDataLog } from './start-data-log';
import { startInProcessNixie } from './start-in-process-nixie';
import { startSeedMemory } from './start-seed-memory';

async function setupTest(texts: readonly string[] = []) {
  const items: { itemID: string; text: string }[] = [];

  const nixie = await startInProcessNixie({
    beforeStart: async (files) => {
      if (texts.length === 0) {
        return;
      }

      const data = await startDataLog({
        dataDir: files.dataDir,
        deploymentKey: files.deploymentKey,
        clock: systemClock,
      });

      try {
        const memory = await startSeedMemory(data.context);

        try {
          for (const text of texts) {
            const item = await memory.remember({
              text,
              provenance: {
                origin: 'owner',
                source: 'owner',
                taskID: null,
                proposalID: null,
                checks: null,
              },
            });

            items.push({ itemID: item.itemID, text });
          }
        } finally {
          await memory.stop();
        }
      } finally {
        await data.writer.stop();
      }
    },
    isGoogleOff: true,
    isDevicesOff: true,
    isMcpOff: true,
    isComputerOff: true,
    isCodeOff: true,
  });

  return { nixie, items };
}

test('it finds the key and match of a recalled item, which leaves no guest file', async () => {
  // BM25 needs three items to rank the match.
  const ctx = await setupTest([
    'The spare key sits under the blue flowerpot',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  const api = await createTestClient(ctx.nixie);

  const [item] = ctx.items;

  invariant(item);

  ctx.nixie.guest.addReplies(
    { toolUse: { name: 'memory.recall', input: { query: 'spare key' } } },
    { text: 'Under the flowerpot.' },
  );

  await sendClientMessage(api.client, { text: 'Where is the spare key?' }, 'Under the flowerpot.');

  const traces = await readItemTraces(ctx.nixie, api.client, item);

  expect(ctx.nixie.toolResults.at(-1)?.result).toContain(item.text);

  expect(traces).toMatchObject({
    hasKey: true,
    isMatched: true,
    guestFiles: [],
  });
});

test('it finds no trace of an item that does not exist', async () => {
  const ctx = await setupTest();
  const api = await createTestClient(ctx.nixie);

  const traces = await readItemTraces(ctx.nixie, api.client, {
    itemID: 'b3c1f7e2-5a94-4d0e-8f6b-2c7d9e1a4b38',
    text: 'Keeps a kayak in the garage',
  });

  expect(traces).toStrictEqual({ hasKey: false, isMatched: false, guestFiles: [] });
});
