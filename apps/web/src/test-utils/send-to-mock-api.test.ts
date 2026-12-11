import { expect, test } from 'bun:test';
import { sendToMockAPI } from './send-to-mock-api';

test('it answers a request from the mock API', async () => {
  const response = await sendToMockAPI('http://api.test/rpc/sessions/list', {
    body: '{}',
    method: 'POST',
  });

  expect({ status: response.status, text: await response.text() }).toStrictEqual({
    status: 403,
    text: 'the client header is missing',
  });
});
