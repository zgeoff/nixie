import { expect, test } from 'bun:test';
import { buildMockPreview } from '../../test-utils/build-mock-preview';
import { startStubPreviewService } from '../../test-utils/start-stub-preview-service';
import { readPreviewEndpoints } from './read-preview-endpoints';

test("it opens the preview and gives its app's origin once it is ready", async () => {
  const stub = startStubPreviewService({
    open: { output: buildMockPreview({ url: 'https://pull-7.previews.example/' }) },
  });

  const endpoints = await readPreviewEndpoints(stub.env, () =>
    Promise.resolve(buildMockPreview({ status: 'asleep' })),
  );

  const calls = stub.calls.map((call) => [call.procedure, call.input]);

  expect({ endpoints, calls }).toStrictEqual({
    endpoints: { web: 'https://pull-7.previews.example' },
    calls: [['open', { previewID: 'pv_k3f9x2' }]],
  });
});

test('it says why the listed preview failed once opening it has started another try', async () => {
  const stub = startStubPreviewService({
    open: { output: buildMockPreview({ status: 'queued', url: null }) },
  });

  const read = readPreviewEndpoints(stub.env, () =>
    Promise.resolve(
      buildMockPreview({
        status: 'failed',
        failure: { step: 'build', message: 'the build exited 1' },
      }),
    ),
  );

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message:
      'The preview is not ready: it is queued, and the try before failed: the build exited 1.',
  });
});

test('it refuses with the reason of a failed deploy, with no address in it', async () => {
  const stub = startStubPreviewService({
    open: {
      output: buildMockPreview({
        status: 'failed',
        failure: { step: 'build', message: 'no answer from http://host.example/build' },
      }),
    },
  });

  const read = readPreviewEndpoints(stub.env, () => Promise.resolve(buildMockPreview()));

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: 'The preview failed to deploy: no answer from <address>.',
  });
});
