import { expect, test } from 'bun:test';
import { buildMockPreview } from '../../test-utils/build-mock-preview';
import { startStubPreviewService } from '../../test-utils/start-stub-preview-service';
import { createPreviewHost } from './create-preview-host';

test("it runs a command in the preview's nixie container, its flags included, and returns its result", async () => {
  const stub = startStubPreviewService({
    run: { output: { exitCode: 3, stdout: 'paused\n', stderr: 'warn\n', isTruncated: false } },
  });

  const host = createPreviewHost(stub.env, () => Promise.resolve(buildMockPreview()));

  const ran = await host.run({
    argv: ['/app/preview/run-preview.sh', 'reset', '--keep-sessions', '--yes'],
    access: 'read-write',
  });

  expect({ ran, input: stub.calls[0]?.input }).toStrictEqual({
    ran: { exitCode: 3, stdout: 'paused\n', stderr: 'warn\n' },
    input: {
      previewID: 'pv_k3f9x2',
      service: 'nixie',
      argv: ['/app/preview/run-preview.sh', 'reset', '--keep-sessions', '--yes'],
    },
  });
});

test('it refuses a result whose output the service cut', async () => {
  const stub = startStubPreviewService({
    run: { output: { exitCode: 0, stdout: 'part', stderr: '', isTruncated: true } },
  });

  const host = createPreviewHost(stub.env, () => Promise.resolve(buildMockPreview()));
  const ran = host.run({ argv: ['cat', '/data/log'], access: 'read-only' });

  await expect(ran).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service cut the output of the command',
  });
});

test('it refuses a command that takes input', async () => {
  const stub = startStubPreviewService({});
  const host = createPreviewHost(stub.env, () => Promise.resolve(buildMockPreview()));
  const ran = host.run({ argv: ['cat'], access: 'read-only', stdin: 'seed' });

  await expect(ran).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service takes no input for a command',
  });
});

test('it refuses to follow a command', async () => {
  const stub = startStubPreviewService({});
  const host = createPreviewHost(stub.env, () => Promise.resolve(buildMockPreview()));

  const stopped = new AbortController();

  const followed = host.follow({
    argv: ['tail', '-F', '/data/log'],
    access: 'read-only',
    signal: stopped.signal,
    onLine: stopped.abort.bind(stopped),
  });

  await expect(followed).rejects.toMatchObject({
    code: 'environment',
    message: 'the preview service follows no command',
  });
});
