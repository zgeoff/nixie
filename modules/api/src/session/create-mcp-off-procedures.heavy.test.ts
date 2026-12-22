import { expect, test } from 'bun:test';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

test('it answers FEATURE_OFF to mcp.listServers when no mcp feature is mounted', async () => {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, owner.token, 'https://nixie.example.org');
  const answer = client.mcp.listServers();

  await Promise.allSettled([answer]);

  await expect(answer).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'mcp' } });
});

test('it answers UNAUTHORIZED to mcp.listServers for a caller with no session when no mcp feature is mounted', async () => {
  const api = await startTestAPI();

  const client = buildTestClient(api.url, 'no-such-token', 'https://nixie.example.org');
  const answer = client.mcp.listServers();

  await Promise.allSettled([answer]);

  await expect(answer).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});
