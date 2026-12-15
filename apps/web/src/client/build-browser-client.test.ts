import { expect, test } from 'bun:test';
import { createDeviceSession } from '../test-utils/create-device-session';
import { sendTestRequest } from '../test-utils/send-test-request';
import { buildBrowserClient } from './build-browser-client';

test('it sends each call through the fetch it is given', async () => {
  await createDeviceSession();

  const sent: string[] = [];

  const client = buildBrowserClient((url, init) => {
    sent.push(url);

    return sendTestRequest(url, init);
  });

  await client.sessions.list();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toEndWith('/rpc/sessions/list');
});
