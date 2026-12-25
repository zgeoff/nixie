import type { OpenedRevision } from '../types.ts';

// One revision of a widget with its page, as v1's seals opened it.
export function buildMockOpenedRevision(overrides: Partial<OpenedRevision> = {}): OpenedRevision {
  return {
    revision: 'rev-1',
    atMs: 1000,
    body: {
      manifest: { name: 'Tide board' },
      manifestBlobID: 'settings-1',
      files: [{ path: 'index.html', mediaType: 'text/html', blobID: 'blob-1' }],
    },
    ...overrides,
  };
}
