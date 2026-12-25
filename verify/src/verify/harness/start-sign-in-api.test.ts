import { expect, onTestFinished, test } from 'bun:test';
import { startSignInAPI } from './start-sign-in-api.ts';

function setupTest() {
  const api = startSignInAPI();

  onTestFinished(api.stop);

  const ask = async (path: string, body: string) => {
    const answer = await fetch(new URL(path, api.url), { method: 'POST', body });

    return { status: answer.status, text: await answer.text() };
  };

  return {
    api,
    readApproval: async () => {
      const answer = await ask('/api/accounts/deviceauth/token', '{}');

      return answer.status;
    },
    renew: () => ask('/oauth/token', '{"grant_type":"refresh_token"}'),
  };
}

test('it says that nobody typed the code until a check approves the sign-in', async () => {
  const ctx = setupTest();

  const before = await ctx.readApproval();

  ctx.api.update('approved');

  expect([before, await ctx.readApproval()]).toStrictEqual([403, 200]);
});

test('it renews an approved sign-in, and refuses one that a check ended', async () => {
  const ctx = setupTest();

  ctx.api.update('approved');

  const renewed = await ctx.renew();

  ctx.api.update('ended');

  const refused = await ctx.renew();

  expect({ renewed, refused }).toStrictEqual({
    renewed: { status: 200, text: expect.stringContaining('access_token') },
    refused: { status: 400, text: '{"error":"invalid_grant"}' },
  });
});
