import { expect, test } from 'bun:test';
import { buildMockPreview } from '../../test-utils/build-mock-preview';
import { startStubPreviewService } from '../../test-utils/start-stub-preview-service';
import { readPreview } from './read-preview';

test("it returns the newest preview the service lists for the branch's pull request", async () => {
  const stub = startStubPreviewService({
    list: { output: [buildMockPreview(), buildMockPreview({ previewID: 'pv_older1' })] },
  });

  const preview = await readPreview(stub.env, () =>
    Promise.resolve({ repo: 'octo/garden', number: 7 }),
  );

  expect({ preview, input: stub.calls[0]?.input }).toStrictEqual({
    preview: buildMockPreview(),
    input: { repo: 'octo/garden', pullRequest: 7 },
  });
});

test('it says that the pull request has no preview yet when the service lists none', async () => {
  const stub = startStubPreviewService({ list: { output: [] } });
  const read = readPreview(stub.env, () => Promise.resolve({ repo: 'octo/garden', number: 7 }));

  await expect(read).rejects.toMatchObject({
    code: 'environment',
    message: 'Pull request 7 has no preview yet.',
  });
});
