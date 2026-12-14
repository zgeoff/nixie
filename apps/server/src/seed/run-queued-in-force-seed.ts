import type { SeedResult } from '@heynixie/definitions';
import { runInForceSeed } from '@heynixie/definitions';
import { buildSeedContext } from './build-seed-context';
import type { SeedParts } from './run-queued-seed';
import { runQueuedSeed } from './run-queued-seed';

export function runQueuedInForceSeed(parts: SeedParts): Promise<SeedResult> {
  return runQueuedSeed(parts, () =>
    runInForceSeed({
      ...buildSeedContext(parts),
      builtInBudgets: parts.context.budgets?.builtIn() ?? [],
    }),
  );
}
