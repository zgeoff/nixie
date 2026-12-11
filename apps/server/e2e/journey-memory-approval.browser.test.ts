import { expect, test } from 'bun:test';
import { createTestClient, sendClientMessage } from '@heynixie/server/test-utils';
import { setupSignedInBrowser, waitForPage } from '@heynixie/web/test-utils';
import { readModelRequest } from '../src/test-utils/read-model-request';
import { startWebJourney } from '../src/test-utils/start-web-journey';

async function setupTest() {
  const journey = await startWebJourney();
  const api = await createTestClient(journey.server);

  await setupSignedInBrowser(journey.view, { appURL: journey.appURL, token: api.token });

  return { ...journey, api };
}

test('it applies a memory that cites the message it came from, and shows the cited message on the memory page', async () => {
  const ctx = await setupTest();

  // the starter rules allow a memory write, so it applies at once with a notice
  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__log_read', input: {} } },
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: (body) => ({
          text: 'The user keeps bees on the allotment.',
          gist: 'keeps bees',
          topic: 'allotment',
          eventIDs: [readModelRequest(body).ownerEventID],
        }),
      },
    },
    { text: 'I will remember that.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'I took the bees some sugar water today.' },
    'I will remember that.',
    { timeoutMs: 5000 },
  );

  await ctx.view.navigate(`${ctx.appURL}/memory`);

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('The user keeps bees on the allotment.')",
  );

  const items = await ctx.nixie.readMemoryItems();

  expect(items.map((item) => item.state)).toStrictEqual(['active']);
});
