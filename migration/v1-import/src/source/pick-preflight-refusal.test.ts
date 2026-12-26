import { expect, test } from 'bun:test';
import { buildPreflightFacts } from '../test-utils/build-preflight-facts.ts';
import type { PreflightFacts } from './pick-preflight-refusal.ts';
import { pickPreflightRefusal } from './pick-preflight-refusal.ts';

test('it finds nothing to refuse in complete inputs', () => {
  expect(pickPreflightRefusal(buildPreflightFacts())).toBeNull();
});

test('it lets an empty write-ahead log through', () => {
  expect(pickPreflightRefusal(buildPreflightFacts({ walBytes: { 'nixie.db-wal': 0 } }))).toBeNull();
});

test.each([
  ['source-missing', { sourceIsDirectory: false }],
  ['source-incomplete', { sourceFiles: ['nixie.db'] }],
  ['source-restoring', { sourceFiles: ['nixie.db', 'keys.db', 'restore-incomplete'] }],
  ['source-unclean', { walBytes: { 'keys.db-wal': 4096 } }],
  ['source-incomplete', { irregularFiles: ['nixie.db'] }],
  ['source-unclean', { walBytes: { 'nixie.db-journal': 512 } }],
  ['key-missing', { keyFileIsFile: false }],
  ['fingerprint-missing', { fingerprintIsFile: false }],
  ['key-missing', { targetKeyFileIsFile: false }],
  ['target-exists', { targetExists: true }],
  ['target-exists', { targetCompanions: ['nixie.db-lock'] }],
  ['target-exists', { targetParentIsDirectory: false }],
  ['target-in-source', { targetParentRealPath: '/data/v1' }],
  ['target-in-source', { targetParentRealPath: '/data/v1/sub' }],
  ['target-in-source', { targetParentRealPath: '/data/v1/..archive' }],
  ['target-in-source', { filesDir: '/data/v1/files' }],
  ['files-folder', { filesDirState: 'holds-files' }],
  ['files-folder', { filesDirState: 'no-folder' }],
  ['files-folder', { filesDirState: 'no-parent' }],
] satisfies [string, Partial<PreflightFacts>][])('it refuses %s', (code, overrides) => {
  expect(pickPreflightRefusal(buildPreflightFacts(overrides))).toMatchObject({ code });
});

test('it lets a target beside the source through', () => {
  expect(
    pickPreflightRefusal(buildPreflightFacts({ targetParentRealPath: '/data/v1-next' })),
  ).toBeNull();
});
