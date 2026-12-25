import { expect, test } from 'bun:test';
import { previewSchema } from '../verify/preview/preview-schema';
import { buildMockPreview } from './build-mock-preview';

test('it builds a preview that the schema reads back whole, with the fields a test gives', () => {
  const preview = buildMockPreview({ status: 'asleep', url: null });

  expect(previewSchema.parse(preview)).toStrictEqual({
    previewID: 'pv_k3f9x2',
    status: 'asleep',
    deployedCommit: '4f1c2a9b7e3d5f6a8b9c0d1e2f3a4b5c6d7e8f90',
    url: null,
    failure: null,
  });
});
