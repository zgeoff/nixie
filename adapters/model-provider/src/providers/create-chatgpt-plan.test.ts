import { expect, test } from 'bun:test';
import type { FeatureNetwork } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { createChatgptPlan } from './create-chatgpt-plan.ts';

interface Sent {
  readonly url: string;
  readonly body: string;
}

function setupTest() {
  const sent: Sent[] = [];

  // One answer for each address of the sign-in, which a test replaces.
  const answers = {
    usercode: () =>
      Response.json({ device_auth_id: 'device-fern', user_code: 'FERN-1234', interval: '7' }),
    token: () =>
      Response.json({ authorization_code: 'approval-fern', code_verifier: 'verifier-fern' }),
    trade: () => new Response('', { status: 500 }),
  };

  const network: FeatureNetwork = {
    fetch: async (url, init) => {
      sent.push({ url, body: await new Request(url, init).text() });

      if (url.endsWith('/usercode')) {
        return answers.usercode();
      }

      return url.endsWith('/deviceauth/token') ? answers.token() : answers.trade();
    },
    connect: () => Promise.reject(new Error('the sign-in opens no socket')),
  };

  const signIn = createChatgptPlan().connect;

  const never = new AbortController().signal;

  const handle = '{"deviceAuthID":"device-fern","userCode":"FERN-1234"}';

  const claims = {
    email: 'ada@orchard.test',
    sub: 'reader-9',
    'https://api.openai.com/auth': { chatgpt_plan_type: 'plus', chatgpt_account_id: 'account-9' },
  };

  const idToken = `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

  return {
    sent,
    idToken,
    answers,
    start: () => signIn.start(network, never),
    check: () => signIn.check(handle, network, never),
  };
}

test('it sends the credential of chatgpt-plan to its one address alone', () => {
  const provider = createChatgptPlan();

  expect({
    id: provider.id,
    reaches: provider.reaches,
    sites: provider.connect.sites,
    signInOrigin: provider.connect.signInOrigin,
  }).toMatchObject({
    id: 'chatgpt-plan',
    reaches: { origin: 'https://chatgpt.com' },
    sites: {
      origins: ['https://chatgpt.com'],
      paths: ['/backend-api/codex/responses'],
      placement: { header: 'authorization', scheme: 'bearer' },
    },
    signInOrigin: 'https://auth.openai.com',
  });
});

test('it polls every interval the code request names until the code is approved', async () => {
  const ctx = setupTest();

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'started',
    address: 'https://auth.openai.com/codex/device',
    code: 'FERN-1234',
    handle: '{"deviceAuthID":"device-fern","userCode":"FERN-1234"}',
    everyMs: 7000,
    lastsMs: 900_000,
  });
});

test('it says device code login is off on a 404 for the code request, and writes no file', async () => {
  const ctx = setupTest();

  ctx.answers.usercode = () => new Response('', { status: 404 });

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'off',
    reason: expect.stringContaining("ChatGPT's security settings"),
  });
});

test.each([403, 404])(
  'it waits while OpenAI answers %i, before the code is typed',
  async (status) => {
    const ctx = setupTest();

    ctx.answers.token = () => new Response('', { status });

    const checked = await ctx.check();

    expect(checked).toStrictEqual({ kind: 'waiting' });
  },
);

test('it trades an approval for a token and names who signed in', async () => {
  const ctx = setupTest();

  ctx.answers.trade = () =>
    Response.json({
      id_token: ctx.idToken,
      access_token: 'access-fern',
      refresh_token: 'refresh-fern',
    });

  const checked = await ctx.check();

  expect({ checked, sent: ctx.sent }).toStrictEqual({
    checked: {
      kind: 'accepted',
      token: 'refresh-fern',
      account: 'ada@orchard.test, plan plus',
      identity: JSON.stringify(['reader-9', 'account-9']),
    },
    sent: [
      {
        url: 'https://auth.openai.com/api/accounts/deviceauth/token',
        body: '{"device_auth_id":"device-fern","user_code":"FERN-1234"}',
      },
      {
        url: 'https://auth.openai.com/oauth/token',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
          code: 'approval-fern',
          redirect_uri: 'https://auth.openai.com/deviceauth/callback',
          code_verifier: 'verifier-fern',
        }).toString(),
      },
    ],
  });
});

test('it ends the sign-in when the token names no account', async () => {
  const ctx = setupTest();

  ctx.answers.trade = () => Response.json({ id_token: 'h.e30.s', refresh_token: 'refresh-fern' });

  const checked = await ctx.check();

  expect(checked).toStrictEqual({
    kind: 'refused',
    reason: 'The sign-in gave no account, plan and email, so nixie kept nothing.',
  });
});

test.each(['token', 'trade'] as const)(
  'it ends the sign-in when OpenAI refuses the %s',
  async (step) => {
    const ctx = setupTest();

    ctx.answers[step] = () => new Response('', { status: 400 });

    const checked = await ctx.check();

    expect(checked).toStrictEqual({
      kind: 'refused',
      reason: 'OpenAI refused the sign-in. Connect again.',
    });
  },
);

test.each([408, 429, 503])('it fails the look, and refuses nothing, on a %i', async (status) => {
  const ctx = setupTest();

  ctx.answers.token = () => new Response('', { status });

  const looked = await toSettledResult(ctx.check());

  expect(looked).toMatchObject({ status: 'rejected' });
});

test('it prints no token, code or verifier', async () => {
  const ctx = setupTest();

  ctx.answers.trade = () => Response.json({ refresh_token: 'refresh-fern' });

  const looked = await toSettledResult(ctx.check());

  expect(looked).toStrictEqual({
    status: 'rejected',
    reason: new Error('OpenAI answered the sign-in with status 200 and nothing nixie can read'),
  });
});

test.each([
  ['0.0005', 1000],
  ['86400', 60_000],
  ['soon', 5000],
])(
  'it asks once every 1 to 60 whole seconds when the code request names %p',
  async (interval, everyMs) => {
    const ctx = setupTest();

    ctx.answers.usercode = () =>
      Response.json({ device_auth_id: 'device-fern', user_code: 'FERN-1234', interval });

    const started = await ctx.start();

    expect(started).toMatchObject({ kind: 'started', everyMs });
  },
);

test('it reads no answer over 64 KiB', async () => {
  const ctx = setupTest();

  ctx.answers.usercode = () =>
    Response.json({ device_auth_id: 'device-fern', user_code: 'F'.repeat(65_536) });

  const started = await toSettledResult(ctx.start());

  expect(started.status).toBe('rejected');
});

test('it quotes nothing of a handle it can not read', async () => {
  const signIn = createChatgptPlan().connect;

  const checked = await toSettledResult(
    signIn.check(
      'handle-fern',
      {
        fetch: () => Promise.reject(new Error('the sign-in sends nothing')),
        connect: () => Promise.reject(new Error('the sign-in opens no socket')),
      },
      new AbortController().signal,
    ),
  );

  expect(checked).toMatchObject({
    status: 'rejected',
    reason: { message: 'nixie can not read the handle of this sign-in' },
  });
});
