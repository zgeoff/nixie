import { readLiveAddressRefs } from '@heynixie/connections/runtime';
import type { SeedResult } from '@heynixie/definitions';
import { runInForceSeed } from '@heynixie/definitions';
import { readArmedReminders } from '@heynixie/reminders';
import type { SeedParts } from './run-queued-seed';
import { runQueuedSeed } from './run-queued-seed';

export function runQueuedInForceSeed(parts: SeedParts): Promise<SeedResult> {
  return runQueuedSeed(parts, () =>
    runInForceSeed({
      log: parts.context.log,
      buildPolicy: parts.buildPolicy,
      builtInBudgets: parts.context.budgets?.builtIn() ?? [],
      readExtraArmed: readArmedReminders,
      readSelfPlaces: readLiveAddressRefs,
    }),
  );
}
