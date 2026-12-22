import { expect, test } from 'bun:test';
import { rejectOnStartRetry } from './reject-on-start-retry';

test('it rejects with the exit once nixie exits before ready with no retry', async () => {
  const ready = Promise.withResolvers<never>();
  const wait = rejectOnStartRetry(ready.promise, { readStdout: () => '' }, { hasExited: true });

  ready.reject(new Error('nixie exited without the log event ready'));

  await expect(wait).rejects.toThrow('nixie exited without the log event ready');
});

test("it rejects with the retry's message once nixie logs a retry and has not reported ready", async () => {
  const ready = Promise.withResolvers<never>();

  const retry = JSON.stringify({
    event: 'start.retry',
    step: 'sandbox_runner',
    message: 'the sandbox host runs version 4, and the client takes 5',
  });

  await expect(
    rejectOnStartRetry(ready.promise, { readStdout: () => `${retry}\n` }, { hasExited: false }),
  ).rejects.toThrow(
    'nixie retried its start step sandbox_runner: the sandbox host runs version 4, and the client takes 5',
  );
});

test('it resolves once nixie reports ready before the retry it recovered from is read', async () => {
  const ready = Promise.withResolvers<undefined>();
  const output = { stdout: '' };

  const wait = rejectOnStartRetry(
    ready.promise,
    { readStdout: () => output.stdout },
    { hasExited: false },
  );

  ready.resolve(undefined);

  output.stdout = `${JSON.stringify({ event: 'start.retry', step: 'add_images', message: 'the image store was busy' })}\n`;

  await expect(wait).toResolve();
});
