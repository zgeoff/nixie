import { expect, onTestFinished, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import { GOOGLE, PERMISSION_SCOPES, TOKEN_ORIGIN } from '../constants.ts';
import { startStandInGoogle } from './start-stand-in-google.ts';

function setupTest() {
  const google = startStandInGoogle();

  onTestFinished(google.stop);

  const gmailURL = 'https://gmail.googleapis.com/gmail/v1/users/me/labels';

  const opened = createNetworkPass(
    [
      { origin: TOKEN_ORIGIN, within: null },
      { origin: 'https://gmail.googleapis.com', within: null },
    ],
    new AbortController().signal,
  );

  const post = (url: string, form: Record<string, string>) =>
    google.network.fetch(opened.pass, url, {
      method: 'POST',
      body: new URLSearchParams(form).toString(),
    });

  return {
    google,
    gmailURL,
    post,
    ask: (url: string) => google.network.fetch(opened.pass, url),

    // Signs in as nixie does, and gives what the token site answers.
    signIn: async () => {
      const page = new URL(GOOGLE.authorizeURL);

      page.searchParams.set('scope', `openid ${PERMISSION_SCOPES.gmail}`);
      page.searchParams.set('redirect_uri', 'https://nixie.example.org/sign-in/return');
      page.searchParams.set('state', 'state-1');

      const back = await google.agree(
        page.href,
        { subject: '1001', address: 'robin@library.example' },
        { leftOut: ['gmail'] },
      );

      const reply = await post(GOOGLE.tokenURL, { code: back.get('code') ?? '' });
      const token: unknown = await reply.json();

      return { back, token };
    },
  };
}

test('it sends your browser back with a code that works once, and leaves out what you unticked', async () => {
  const ctx = setupTest();

  const signedIn = await ctx.signIn();
  const again = await ctx.post(GOOGLE.tokenURL, { code: signedIn.back.get('code') ?? '' });

  expect(Object.fromEntries(signedIn.back)).toMatchObject({
    state: 'state-1',
    iss: 'https://accounts.google.com',
  });

  expect(signedIn.token).toMatchObject({ scope: 'openid', refresh_token: expect.any(String) });
  expect(again.status).toBe(400);
});

test('it ends the grant of an account that nixie revokes', async () => {
  const ctx = setupTest();

  await ctx.signIn();

  const [sent] = ctx.google.requests;

  const revoked = await ctx.post(GOOGLE.revokeURL, { token: 'refresh-turnip-3' });
  const renewed = await ctx.post(GOOGLE.tokenURL, { refresh_token: 'refresh-turnip-3' });

  expect(sent?.address).toBe('https://oauth2.googleapis.com/token');
  expect([revoked.status, renewed.status]).toStrictEqual([200, 400]);
});

test("it answers a request with no token as Google's APIs do", async () => {
  const ctx = setupTest();

  const reply = await ctx.ask(ctx.gmailURL);
  const body: unknown = await reply.json();

  expect(reply.status).toBe(401);
  expect(body).toStrictEqual({ error: { code: 401, errors: [{ reason: 'authError' }] } });
});

test('it refuses a place that is not on the pass, before a request leaves', async () => {
  const ctx = setupTest();
  const asked = ctx.ask('https://www.googleapis.com/drive/v3/files');

  await expect(asked).rejects.toThrow('the work never named it');

  expect(ctx.google.requests).toStrictEqual([]);
});

test('it follows no redirect', async () => {
  const ctx = setupTest();

  ctx.google.answers.set(
    ctx.gmailURL,
    () => new Response(null, { status: 302, headers: { location: 'https://example.org/' } }),
  );

  const asked = ctx.ask(ctx.gmailURL);

  await expect(asked).rejects.toThrow('a redirect');

  expect(ctx.google.requests).toHaveLength(1);
});

test('it stops the Google stand-in when the test ends', () => {
  const ctx = setupTest();
  const url = ctx.google.url;

  onTestFinished(async () => {
    await expect(fetch(url)).rejects.toMatchObject({
      code: expect.stringMatching(/^(?:ECONNREFUSED|ConnectionRefused)$/u),
    });
  });
});
