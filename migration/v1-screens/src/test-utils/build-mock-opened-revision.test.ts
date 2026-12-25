import { expect, test } from 'bun:test';
import { buildMockOpenedRevision } from './build-mock-opened-revision.ts';

test('#buildMockOpenedRevision keeps what the test gives and fills in the rest', () => {
  expect(buildMockOpenedRevision({ revision: 'rev-lost', body: null })).toStrictEqual({
    revision: 'rev-lost',
    atMs: 1000,
    body: null,
  });
});
