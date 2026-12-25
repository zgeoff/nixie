import { expect, onTestFinished, test } from 'bun:test';
import { startStubPreviewService } from '../../test-utils/start-stub-preview-service';
import { runPreviewService } from './run-preview-service';

test("it returns what the service's command printed, run with the token from the environment", async () => {
  const stub = startStubPreviewService({ list: { output: [] } });

  const answer = await runPreviewService(stub.env, ['list', '--repo', 'octo/garden']);

  expect({ answer, calls: stub.calls }).toStrictEqual({
    answer: [],
    calls: [{ procedure: 'list', token: 'Bearer invented-token', input: { repo: 'octo/garden' } }],
  });
});

test("it refuses with the service's own refusal, such as a host with no room", async () => {
  const stub = startStubPreviewService({
    open: {
      status: 500,
      output: {
        defined: true,
        code: 'machine-no-room',
        message: 'The machine host has no room to wake the preview.',
      },
    },
  });

  const opened = runPreviewService(stub.env, ['open', 'pv_k3f9x2']);

  await expect(opened).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service refused: The machine host has no room to wake the preview.',
  });
});

test('it says to set the token when the service refuses it', async () => {
  const stub = startStubPreviewService({
    list: {
      status: 401,
      output: { defined: false, code: 'UNAUTHORIZED', message: 'Unauthorized' },
    },
  });

  const listed = runPreviewService(stub.env, ['list']);

  await expect(listed).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service refused: Unauthorized',
    hint: expect.stringContaining('Set STICKYBEAK_TOKEN'),
  });
});

test('it says that the service did not answer, and names no address, when nothing listens', async () => {
  const listener = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
  const url = `http://127.0.0.1:${String(listener.port)}`;

  await listener.stop(true);

  const listed = runPreviewService({ STICKYBEAK_URL: url, STICKYBEAK_TOKEN: 'invented-token' }, [
    'list',
  ]);

  await expect(listed).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service did not answer',
  });
});

test('it says that the service did not answer when the signal stops a waiting command', async () => {
  const silent = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => new Promise<Response>(() => {}),
  });

  onTestFinished(() => silent.stop(true));

  const env = {
    STICKYBEAK_URL: `http://127.0.0.1:${String(silent.port)}`,
    STICKYBEAK_TOKEN: 'invented-token',
  };

  const listed = runPreviewService(env, ['list'], AbortSignal.timeout(1500));

  await expect(listed).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service did not answer',
  });
});

test.each([
  { name: 'address', env: { STICKYBEAK_TOKEN: 'invented-token' } },
  { name: 'token', env: { STICKYBEAK_URL: 'http://previews.example' } },
])('it refuses to run with no $name', async (row) => {
  const listed = runPreviewService(row.env, ['list']);

  await expect(listed).rejects.toMatchObject({
    code: 'environment',
    message: 'The preview target needs STICKYBEAK_URL and STICKYBEAK_TOKEN.',
  });
});
