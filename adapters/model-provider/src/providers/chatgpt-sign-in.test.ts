import { expect, test } from 'bun:test';
import type { SendOut } from '@heynixie/agent';
import { chatGPTSignIn } from './chatgpt-sign-in.ts';

interface Answers {
  readonly usercode?: () => Response;
  readonly token?: () => Response;
  readonly trade?: () => Response;
}

function setupTest(answers: Answers) {
  const sent: { readonly path: string; readonly body: string }[] = [];

  const never = new AbortController().signal;

  const send: SendOut = async (url, init) => {
    const request = new Request(url, init);
    const path = new URL(url).pathname;

    sent.push({ path, body: await request.text() });

    if (path.endsWith('/usercode')) {
      return (
        answers.usercode?.() ??
        Response.json({ device_auth_id: 'device-fern', user_code: 'FERN-1234', interval: '7' })
      );
    }

    return path.endsWith('/deviceauth/token')
      ? (answers.token?.() ??
          Response.json({ authorization_code: 'approval-fern', code_verifier: 'verifier-fern' }))
      : (answers.trade?.() ?? new Response('', { status: 500 }));
  };

  return {
    sent,
    start: () => chatGPTSignIn.start(send, never),
    check: () =>
      chatGPTSignIn.check(
        JSON.stringify({ deviceAuthID: 'device-fern', userCode: 'FERN-1234' }),
        send,
        never,
      ),
  };
}

test('it gives the address and the code, and asks as often as the provider wants', async () => {
  const ctx = setupTest({});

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

test('it says where to turn device code login on when the account has it off', async () => {
  const ctx = setupTest({ usercode: () => new Response('', { status: 404 }) });

  const started = await ctx.start();

  expect(started).toStrictEqual({
    kind: 'off',
    reason:
      "Device code login is off for this account. Turn it on in ChatGPT's security settings, then connect it again.",
  });
});

test.each([403, 404])('it waits while the provider answers %i', async (status) => {
  const ctx = setupTest({ token: () => new Response('', { status }) });

  const checked = await ctx.check();

  expect(checked).toStrictEqual({ kind: 'waiting' });
});

test('it trades an approval for a token and names who signed in', async () => {
  const claims = {
    email: 'ada@orchard.test',
    'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' },
  };

  const ctx = setupTest({
    trade: () =>
      Response.json({
        id_token: `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`,
        access_token: 'access-fern',
        refresh_token: 'refresh-fern',
      }),
  });

  const checked = await ctx.check();

  expect(checked).toStrictEqual({
    kind: 'accepted',
    token: 'refresh-fern',
    account: 'ada@orchard.test, plan plus',
  });

  expect(ctx.sent.at(-1)).toStrictEqual({
    path: '/oauth/token',
    body: 'grant_type=authorization_code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&code=approval-fern&redirect_uri=https%3A%2F%2Fauth.openai.com%2Fdeviceauth%2Fcallback&code_verifier=verifier-fern',
  });
});

test.each([
  {
    name: 'a token that names no account',
    answers: { trade: () => Response.json({ id_token: 'h.e30.s', refresh_token: 'refresh-fern' }) },
    reason: 'The sign-in gave no account, plan and email, so nothing was stored.',
  },
  {
    name: 'a refused approval',
    answers: { token: () => new Response('', { status: 400 }) },
    reason: 'OpenAI refused the sign-in. Connect it again.',
  },
  {
    name: 'a refused trade',
    answers: { trade: () => new Response('', { status: 400 }) },
    reason: 'OpenAI refused the sign-in. Connect it again.',
  },
])('it ends the sign-in at $name', async (row) => {
  const ctx = setupTest(row.answers);

  const checked = await ctx.check();

  expect(checked).toStrictEqual({ kind: 'refused', reason: row.reason });
});

test('it names no token when the provider breaks off in the middle', async () => {
  const ctx = setupTest({ trade: () => Response.json({ refresh_token: 'refresh-fern' }) });
  const checking = ctx.check();

  await Promise.allSettled([checking]);

  expect(checking).rejects.toThrowWithMessage(
    Error,
    'OpenAI answered the sign-in with status 200 and no more',
  );
});
