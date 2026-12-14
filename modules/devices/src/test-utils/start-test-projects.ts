import { makeErasureRunner } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import { buildTestErasureEffects } from '@heynixie/log/test-utils';
import { createSQLiteBlobStore, startProjects } from '@heynixie/projects';

export function startTestProjects(log: Log) {
  const erasure = makeErasureRunner({
    log,
    definitions,
    effects: buildTestErasureEffects().effects,
  });

  return startProjects({
    log,
    definitions,
    erasure,
    blobs: createSQLiteBlobStore(log.writer),
    limits: { projectBytes: 32_000_000, totalBytes: 64_000_000 },
  });
}

function definitions() {
  return { snapshotHash: 'sha256:test' };
}
