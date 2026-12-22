import { expect, mock, test } from 'bun:test';
import type { WidgetSolution } from '@heynixie/connectors/computer';
import { network } from '@heynixie/mock-server';
import { ignoreRejection } from '@zgeoff/std';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { makeAnswerQueue } from '@zgeoff/testing/mocks';
import { HttpResponse, http } from 'msw';
import { makeCapsolverSolver } from './make-capsolver-solver';

function setupTest() {
  const clock = createFakeClock();

  return {
    clock,
    solver: makeCapsolverSolver({ key: 'capsolver-key-a', fetch: globalThis.fetch, clock }),
  };
}

test.each([
  ['recaptcha_v2', 'ReCaptchaV2TaskProxyLess', 'gRecaptchaResponse'],
  ['turnstile', 'AntiTurnstileTaskProxyLess', 'token'],
] as const)(
  'it solves a %s widget and returns the token the service sends',
  async (family, taskType, tokenField) => {
    const ctx = setupTest();
    const received = mock<(body: unknown) => void>();

    network.use(
      http.post('https://api.capsolver.com/createTask', async (info) => {
        const body: unknown = await info.request.clone().json();

        received(body);

        return HttpResponse.json({ errorId: 0, taskId: 'task-1' });
      }),
      http.post('https://api.capsolver.com/getTaskResult', () =>
        HttpResponse.json({ errorId: 0, status: 'ready', solution: { [tokenField]: 'tok-1' } }),
      ),
    );

    const answer = await ctx.solver.solveWidget({
      family,
      siteKey: 'site-key-a',
      pageURL: 'https://forms.test/signup',
      waitMs: 60_000,
    });

    expect(received).toHaveBeenCalledExactlyOnceWith({
      clientKey: 'capsolver-key-a',
      task: { type: taskType, websiteURL: 'https://forms.test/signup', websiteKey: 'site-key-a' },
    });

    expect(answer).toStrictEqual({ kind: 'solved', token: 'tok-1' });
  },
);

test('it polls the service every 2 seconds until the service reports the answer ready', async () => {
  const ctx = setupTest();

  const nextResult = makeAnswerQueue([
    { errorId: 0, status: 'processing' },
    { errorId: 0, status: 'processing' },
    { errorId: 0, status: 'ready', solution: { token: 'tok-1' } },
  ]);

  network.use(
    http.post('https://api.capsolver.com/createTask', () =>
      HttpResponse.json({ errorId: 0, taskId: 'task-1' }),
    ),
    http.post('https://api.capsolver.com/getTaskResult', () => HttpResponse.json(nextResult())),
  );

  let answer: WidgetSolution | undefined;

  ignoreRejection(
    (async () => {
      answer = await ctx.solver.solveWidget({
        family: 'turnstile',
        siteKey: 'site-key-a',
        pageURL: 'https://forms.test/signup',
        waitMs: 60_000,
      });
    })(),
    'a failed solve leaves no answer, which fails the test',
  );

  await runClockUntil(ctx.clock, () => answer !== undefined, { maxMs: 60_000 });

  expect(answer).toStrictEqual({ kind: 'solved', token: 'tok-1' });
  expect(ctx.clock.delays).toStrictEqual([2000, 2000]);
});

test('it answers balance when the service reports its balance is out', async () => {
  const ctx = setupTest();

  network.use(
    http.post('https://api.capsolver.com/createTask', () =>
      HttpResponse.json({ errorId: 1, errorCode: 'ERROR_ZERO_BALANCE' }),
    ),
  );

  const answer = await ctx.solver.solveWidget({
    family: 'recaptcha_v2',
    siteKey: 'site-key-a',
    pageURL: 'https://forms.test/signup',
    waitMs: 60_000,
  });

  expect(answer).toStrictEqual({ kind: 'balance' });
});

test('it answers failed when the service refuses the key', async () => {
  const ctx = setupTest();

  network.use(
    http.post('https://api.capsolver.com/createTask', () =>
      HttpResponse.json({ errorId: 1, errorCode: 'ERROR_KEY_DOES_NOT_EXIST' }),
    ),
  );

  const answer = await ctx.solver.solveWidget({
    family: 'recaptcha_v2',
    siteKey: 'site-key-a',
    pageURL: 'https://forms.test/signup',
    waitMs: 60_000,
  });

  expect(answer).toStrictEqual({ kind: 'failed' });
});

test('it answers failed when the service returns no task ID', async () => {
  const ctx = setupTest();

  network.use(
    http.post('https://api.capsolver.com/createTask', () => HttpResponse.json({ errorId: 0 })),
  );

  const answer = await ctx.solver.solveWidget({
    family: 'recaptcha_v2',
    siteKey: 'site-key-a',
    pageURL: 'https://forms.test/signup',
    waitMs: 60_000,
  });

  expect(answer).toStrictEqual({ kind: 'failed' });
});

test('it answers failed when the service answers an error page instead of JSON', async () => {
  const ctx = setupTest();

  network.use(
    http.post(
      'https://api.capsolver.com/createTask',
      () => new HttpResponse('<html>bad gateway</html>', { status: 502 }),
    ),
  );

  const answer = await ctx.solver.solveWidget({
    family: 'recaptcha_v2',
    siteKey: 'site-key-a',
    pageURL: 'https://forms.test/signup',
    waitMs: 60_000,
  });

  expect(answer).toStrictEqual({ kind: 'failed' });
});

test('it answers failed when the service cannot be reached', async () => {
  const ctx = setupTest();

  network.use(http.post('https://api.capsolver.com/createTask', () => HttpResponse.error()));

  const answer = await ctx.solver.solveWidget({
    family: 'recaptcha_v2',
    siteKey: 'site-key-a',
    pageURL: 'https://forms.test/signup',
    waitMs: 60_000,
  });

  expect(answer).toStrictEqual({ kind: 'failed' });
});

test('it answers timeout when the service is still processing when the wait runs out', async () => {
  const ctx = setupTest();

  network.use(
    http.post('https://api.capsolver.com/createTask', () =>
      HttpResponse.json({ errorId: 0, taskId: 'task-1' }),
    ),
    http.post('https://api.capsolver.com/getTaskResult', () =>
      HttpResponse.json({ errorId: 0, status: 'processing' }),
    ),
  );

  let answer: WidgetSolution | undefined;

  ignoreRejection(
    (async () => {
      answer = await ctx.solver.solveWidget({
        family: 'recaptcha_v2',
        siteKey: 'site-key-a',
        pageURL: 'https://forms.test/signup',
        waitMs: 3000,
      });
    })(),
    'a failed solve leaves no answer, which fails the test',
  );

  await runClockUntil(ctx.clock, () => answer !== undefined, { maxMs: 60_000 });

  expect(answer).toStrictEqual({ kind: 'timeout' });
});
