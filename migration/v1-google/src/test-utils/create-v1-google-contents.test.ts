import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { createV1GoogleContents } from './create-v1-google-contents.ts';

async function setupTest() {
  const contents = await createV1GoogleContents({
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    connections: [
      { connectionID: 'c-1', shortID: 'plum7orchd' },
      { connectionID: 'c-2', shortID: 'unreadable', isKeyLost: true },
    ],
    addresses: ['c-1'],
  });

  const v1 = createV1TestSource({ records: [], extraSQL: contents.extraSQL });

  onTestFinished(() => {
    v1.close();
  });

  return { contents, source: v1.source };
}

test('it fills the three tables, with a Google account that works as the default', async () => {
  const ctx = await setupTest();

  expect({
    connection: ctx.source.get(
      "SELECT connector_id, status, binding FROM connections WHERE connection_id = 'c-1'",
    ),
    addresses: ctx.source.all('SELECT connection_id FROM connection_addresses'),
    clients: ctx.source.all('SELECT connector_id FROM oauth_clients'),
  }).toStrictEqual({
    connection: { connector_id: 'google', status: 'active', binding: 'enabled' },
    addresses: [{ connection_id: 'c-1' }],
    clients: [{ connector_id: 'google' }],
  });
});

test('it gives the keys of each account but one whose keys are lost', async () => {
  const ctx = await setupTest();

  expect(ctx.contents.extraKeys.map((key) => key.keyID)).toStrictEqual([
    'account-key-c-1',
    'token-key-c-1',
  ]);
});
