import { expect, test } from 'bun:test';
import type { HttpClient } from '@wringer/http';
import { runDataReset } from './run-data-reset.ts';

// The preview's machine runs each compose command. nixie answers 502, then 503, until it serves
// again, which it does only after the marker and the restart.
function setupTest() {
  const calls: string[] = [];
  const preview = { restartExitCode: 0, keepExitCode: 0, servesAgain: true };
  const clock = { nowMs: 0 };

  const exec = (argv: readonly string[]) => {
    const command = argv.slice(4).join(' ');

    calls.push(command);

    const exitCodes = new Map([
      ['restart nixie', preview.restartExitCode],
      ['exec -T nixie /app/preview/run-preview.sh keep-on-start', preview.keepExitCode],
    ]);

    const exitCode = exitCodes.get(command) ?? 0;

    return Promise.resolve({
      exitCode,
      stdout: '',
      stderr: exitCode === 0 ? '' : 'no such service\n',
    });
  };

  const http: HttpClient = {
    request: (request) => {
      calls.push(`GET ${request.path}`);

      const isReady = preview.servesAgain && clock.nowMs >= 1000;
      const status = clock.nowMs === 0 ? 502 : 503;

      return Promise.resolve({
        status: isReady ? 200 : status,
        headers: {},
        body: '',
        json: null,
      });
    },
  };

  const waitClock = {
    nowMs: () => clock.nowMs,
    sleep: (durationMs: number) => {
      clock.nowMs += durationMs;

      return Promise.resolve();
    },
  };

  const ctx = {
    target: 'preview',
    endpoints: { web: 'https://preview.test' },
    exec,
    drivers: { http },
  };

  return { calls, preview, resetData: () => runDataReset(ctx, waitClock) };
}

test('it marks the preview to be emptied, restarts nixie, and waits until it is ready', async () => {
  const ctx = setupTest();

  await ctx.resetData();

  expect(ctx.calls).toStrictEqual([
    'exec -T nixie /app/preview/run-preview.sh empty-on-start',
    'restart nixie',
    'GET /health/ready',
    'GET /health/ready',
    'GET /health/ready',
  ]);
});

test('it fails and takes the mark back when the container does not restart', async () => {
  const ctx = setupTest();

  ctx.preview.restartExitCode = 1;

  await expect(ctx.resetData()).rejects.toMatchObject({
    code: 'check-failed',
    message: "the preview's nixie container did not restart: no such service",
  });

  expect(ctx.calls).toStrictEqual([
    'exec -T nixie /app/preview/run-preview.sh empty-on-start',
    'restart nixie',
    'exec -T nixie /app/preview/run-preview.sh keep-on-start',
  ]);
});

test('it says that the next start empties the preview when it cannot take the mark back', async () => {
  const ctx = setupTest();

  ctx.preview.restartExitCode = 1;
  ctx.preview.keepExitCode = 1;

  await expect(ctx.resetData()).rejects.toMatchObject({
    code: 'check-failed',
    message:
      "the preview's nixie container did not restart: no such service. The reset still waits, so nixie's next start empties the preview",
  });
});

test('it fails when nixie never serves again', async () => {
  const ctx = setupTest();

  ctx.preview.servesAgain = false;

  await expect(ctx.resetData()).rejects.toMatchObject({
    code: 'check-failed',
    message: 'the preview was not ready after its reset: /health/ready answered 503',
  });
});
