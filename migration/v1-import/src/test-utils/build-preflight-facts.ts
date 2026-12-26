import type { PreflightFacts } from '../source/pick-preflight-refusal.ts';

// Complete import inputs: a v1 data directory with both databases, every file present, a new target.
export function buildPreflightFacts(overrides: Partial<PreflightFacts> = {}): PreflightFacts {
  return {
    sourceDir: '/data/v1',
    sourceIsDirectory: true,
    sourceFiles: ['nixie.db', 'keys.db'],
    sourceRealPath: '/data/v1',
    irregularFiles: [],
    walBytes: {},
    keyFileIsFile: true,
    fingerprintIsFile: true,
    targetPath: '/data/v2/nixie.db',
    targetExists: false,
    targetCompanions: [],
    targetParentIsDirectory: true,
    targetParentRealPath: '/data/v2',
    targetKeyFileIsFile: true,
    filesDir: '/data/files',
    filesDirState: 'usable',
    ...overrides,
  };
}
