import { readLiveAddressRefs } from '@heynixie/connections/runtime';
import type { DefinitionsExportSweep } from '@heynixie/definitions';
import { runInForceSeedInTransaction } from '@heynixie/definitions';
import { queueCommitHook } from '@heynixie/log/records';
import type { PlaceContext } from '@heynixie/policy/place';
import { readArmedReminders } from '@heynixie/reminders';
import { recordSeedResult } from '../seed/record-seed-result';
import type { SeedParts } from '../seed/run-queued-seed';

// The in-force seed that a write of the directory runs in its own transaction. A refusal throws, so
// the write rolls back with it, and the server takes the result in once the transaction commits.
export function makePlaceSeed(
  parts: SeedParts,
  exports: DefinitionsExportSweep | null,
): PlaceContext['runInForce'] {
  return async (tx) => {
    const result = await runInForceSeedInTransaction(tx, {
      log: parts.context.log,
      buildPolicy: parts.buildPolicy,
      builtInBudgets: parts.context.budgets?.builtIn() ?? [],
      readExtraArmed: readArmedReminders,
      readSelfPlaces: readLiveAddressRefs,
    });

    if (result.status === 'refused') {
      throw result.error;
    }

    queueCommitHook(tx, () => {
      recordSeedResult(parts, result);
      exports?.wake();
    });
  };
}
