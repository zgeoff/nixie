import { expect, test } from 'bun:test';
import { startGoogleHost } from '../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost({ returnURL: null });

  return host;
}

test('it refuses while nixie has no web address', async () => {
  const ctx = await setupTest();

  await ctx.setClient();

  const connected = await ctx.actInBrowser('google.connect');
  const setup = await ctx.act('google.read-setup');

  expect({ connected, setup }).toMatchObject({
    connected: {
      kind: 'refused',
      refusal: { kind: 'no-web-address' },
      sentence: 'nixie has no web address that Google could send your browser back to.',
    },
    setup: { kind: 'done', value: { returnURL: null, origin: null } },
  });
});
