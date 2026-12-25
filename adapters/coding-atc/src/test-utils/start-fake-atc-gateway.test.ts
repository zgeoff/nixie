import { expect, onTestFinished, test } from 'bun:test';
import { GATEWAY_MAJOR_HEADER } from '@atcx/contract';
import { CONTRACT_MAJOR } from '@atcx/contract/light';
import { startFakeATCGateway } from './start-fake-atc-gateway.ts';

test('it answers a fleet error with HTTP 500 and its code, as the atc gateway does', async () => {
  const gateway = startFakeATCGateway();

  onTestFinished(() => gateway.stop());

  const response = await fetch(`${gateway.url}/rpc/session/get`, {
    method: 'POST',
    headers: {
      authorization: `Bearer pear-pear-pear`,
      'content-type': 'application/json',
      [GATEWAY_MAJOR_HEADER]: String(CONTRACT_MAJOR),
    },
    body: JSON.stringify({ json: { session: 'no-such-session' } }),
  });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 500,
    body: { json: expect.objectContaining({ code: 'no_such_session' }) },
  });
});
