import { expect, test } from 'bun:test';
import type { WidgetSolution } from '@heynixie/connectors/computer';
import { ignoreRejection } from '@zgeoff/std';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { readCaptchaSolver } from './read-captcha-solver';

function setupTest() {
  const clock = createFakeClock({ startMs: 0 });
  let polls = 0;

  const recording = buildRecordingFetch((request) => {
    if (request.url.endsWith('/createTask')) {
      return Response.json({ errorId: 0, taskId: 'task-1' });
    }

    polls += 1;

    return polls < 3
      ? Response.json({ errorId: 0, status: 'processing' })
      : Response.json({ errorId: 0, status: 'ready', solution: { token: 'tok-1' } });
  });

  const solver = readCaptchaSolver(
    { service: 'capsolver', key: 'deployment:solver_key' },
    {
      secrets: { readSetting: () => 'key-from-settings' },
      fetch: recording.fetch,
      clock,
    },
  );

  return { clock, recording, solver };
}

test('it gives no solver for a config with no captcha_solver section', () => {
  expect(
    readCaptchaSolver(undefined, {
      secrets: { readSetting: () => 'unused' },
      fetch: buildRecordingFetch(() => new Response()).fetch,
      clock: createFakeClock(),
    }),
  ).toBeUndefined();
});

test('it asks the service through the fetch it is given and waits on the clock it is given', async () => {
  const ctx = setupTest();
  let answer: WidgetSolution | undefined;

  ignoreRejection(
    (async () => {
      answer = await ctx.solver?.solveWidget({
        family: 'turnstile',
        siteKey: 'site-key-a',
        pageURL: 'https://forms.example/signup',
        waitMs: 60_000,
      });
    })(),
    'a failed solve leaves no answer, which fails the test',
  );

  await runClockUntil(ctx.clock, () => answer !== undefined, { maxMs: 60_000 });

  expect({
    answer,
    delays: ctx.clock.delays,
    requests: ctx.recording.requests.map((request) => request.url),
  }).toStrictEqual({
    answer: { kind: 'solved', token: 'tok-1' },
    delays: [2000, 2000],
    requests: [
      'https://api.capsolver.com/createTask',
      'https://api.capsolver.com/getTaskResult',
      'https://api.capsolver.com/getTaskResult',
      'https://api.capsolver.com/getTaskResult',
    ],
  });
});
