import type { Preview } from '../verify/preview/types';

// A preview as the preview service's API returns it, ready at its URL.
export function buildMockPreview(overrides: Partial<Preview> = {}): Preview {
  return {
    previewID: 'pv_k3f9x2',
    status: 'ready',
    deployedCommit: '4f1c2a9b7e3d5f6a8b9c0d1e2f3a4b5c6d7e8f90',
    url: 'https://pull-7.previews.example',
    failure: null,
    ...overrides,
  };
}
