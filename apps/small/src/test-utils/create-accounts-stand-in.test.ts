import { expect, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import { createAccountsStandIn } from './create-accounts-stand-in.ts';

test('it answers a code with a lasting token, and keeps the form it was sent', async () => {
  const accounts = createAccountsStandIn();

  const opened = createNetworkPass(
    [{ origin: 'https://accounts.garden.test', within: null }],
    new AbortController().signal,
  );

  const response = await accounts.network.fetch(opened.pass, 'https://accounts.garden.test/token', {
    method: 'POST',
    body: 'code=code-foxglove',
  });

  const answer: unknown = await response.json();

  expect({
    answer,
    asked: accounts.requests.map(([path, form]) => [path, form.get('code')]),
  }).toStrictEqual({
    answer: {
      access_token: 'access-foxglove',
      refresh_token: 'refresh-foxglove',
      token_type: 'bearer',
      expires_in: 3600,
    },
    asked: [['/token', 'code-foxglove']],
  });
});
