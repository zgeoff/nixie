import { expect, test } from 'bun:test';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createCapsolver } from './create-capsolver.ts';

interface Sent {
  readonly url: string;
  readonly body: unknown;
}

// Each reply in turn, and the last one again and again. An error stands for a service out of reach.
function setupTest(replies: readonly unknown[]) {
  const clock = createFakeClock();
  const sent: Sent[] = [];

  const abort = new AbortController();

  const waiting = [...replies];

  const context = {
    signal: abort.signal,
    network: {
      fetch: (url: string, init: { readonly body?: unknown } = {}) => {
        invariant(typeof init.body === 'string', 'the request holds JSON');

        const [reply] = waiting.length > 1 ? waiting.splice(0, 1) : waiting;

        sent.push({ url, body: JSON.parse(init.body) });

        const text = typeof reply === 'string' ? reply : JSON.stringify(reply);

        return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(new Response(text));
      },
    },
  };

  const failures: string[] = [];

  const solver = createCapsolver({
    readKey: () => Promise.resolve('a made-up key'),
    clock,
    onFailure: (reason) => {
      failures.push(reason);
    },
  });

  const solve = async (family = 'turnstile') => {
    const answer: { value?: string | null } = {};

    const runSolve = async () => {
      answer.value = await solver.solve(
        { family, siteKey: 'site-key', origin: 'https://tide.example' },
        context,
      );
    };

    const solving = runSolve();

    await runClockUntil(clock, () => answer.value !== undefined, { maxMs: 60_000 });
    await solving;

    return answer.value;
  };

  return { clock, sent, failures, solve };
}

test.each([
  ['recaptcha_v2', 'ReCaptchaV2TaskProxyLess', { gRecaptchaResponse: 'an answer' }],
  ['turnstile', 'AntiTurnstileTaskProxyLess', { token: 'an answer' }],
])('it buys the answer to a %s widget, and names only the site of the page', async (...row) => {
  const [family, type, solution] = row;

  const ctx = setupTest([
    { errorId: 0, taskId: 'task' },
    { errorId: 0, status: 'ready', solution },
  ]);

  const answer = await ctx.solve(family);

  expect(answer).toBe('an answer');

  expect(ctx.sent).toStrictEqual([
    {
      url: 'https://api.capsolver.com/createTask',
      body: {
        clientKey: 'a made-up key',
        task: { type, websiteURL: 'https://tide.example', websiteKey: 'site-key' },
      },
    },
    {
      url: 'https://api.capsolver.com/getTaskResult',
      body: { clientKey: 'a made-up key', taskId: 'task' },
    },
  ]);
});

test('it asks again every 2 seconds until the answer is there', async () => {
  const ctx = setupTest([
    { errorId: 0, taskId: 'task' },
    { errorId: 0, status: 'idle' },
    { errorId: 0, status: 'processing' },
    { errorId: 0, status: 'ready', solution: { token: 'an answer' } },
  ]);

  const answer = await ctx.solve();

  expect({ answer, delays: ctx.clock.delays }).toStrictEqual({
    answer: 'an answer',
    delays: [2000, 2000],
  });
});

test('it gives up after 35 seconds', async () => {
  const ctx = setupTest([
    { errorId: 0, taskId: 'task' },
    { errorId: 0, status: 'processing' },
  ]);

  const answer = await ctx.solve();

  expect({ answer, polls: ctx.sent.length - 1 }).toStrictEqual({ answer: null, polls: 18 });
});

test.each([
  ['the balance is out', { errorId: 1, errorCode: 'ERROR_ZERO_BALANCE' }, 'ERROR_ZERO_BALANCE'],
  ['the key is refused', { errorId: 1, errorCode: 'ERROR_KEY_DENIED' }, 'ERROR_KEY_DENIED'],
  ['no task comes back', { errorId: 0 }, 'the service made no task'],
  ['an error page comes back', '<html>bad gateway</html>', expect.stringContaining('JSON')],
  ['the service is out of reach', new Error('no route'), 'no route'],
])('it has no answer when %s, and says why', async (_name, reply, reason) => {
  const ctx = setupTest([reply]);

  const answer = await ctx.solve();

  expect({ answer, sent: ctx.sent.length, failures: ctx.failures }).toStrictEqual({
    answer: null,
    sent: 1,
    failures: [reason],
  });
});

test('it asks nothing about a widget that the service does not know', async () => {
  const ctx = setupTest([{ errorId: 0 }]);

  const answer = await ctx.solve('puzzle-of-tomorrow');

  expect({ answer, sent: ctx.sent }).toStrictEqual({ answer: null, sent: [] });
});
