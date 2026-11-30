import type { ErasureCleanupCause, ErasureRunnerControl } from '@heynixie/log/erasure';
import { makeErasureRunner } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import { buildTestErasureEffects } from '@heynixie/log/test-utils';

// A runner whose effects touch nothing, so a route test forgets for real over the log and the
// stores. `cleanupSessions` sees each session cleanup the runner runs, and `finishPurges` each evidence
// purge.
export function buildTestErasureRunner(
  log: Log,
  cleanupSessions: (cause: ErasureCleanupCause) => Promise<void> = () => Promise.resolve(),
  finishPurges: (recordSequence: number) => Promise<void> = () => Promise.resolve(),
): ErasureRunnerControl {
  const fake = buildTestErasureEffects();

  return makeErasureRunner({
    log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    effects: { ...fake.effects, cleanupSessions, finishPurges },
  });
}
