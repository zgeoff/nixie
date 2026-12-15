import { readLiveAddressRefs } from '@heynixie/connections/runtime';
import type { InForceSeedOptions } from '@heynixie/definitions';
import { readArmedReminders } from '@heynixie/reminders';
import type { SeedParts } from './run-queued-seed';

// A seed replaces the whole schedule, so leaving out active reminders withdraws their triggers.
export function buildSeedContext(parts: SeedParts) {
  return {
    log: parts.context.log,
    buildPolicy: parts.buildPolicy,
    readExtraArmed: readArmedReminders,
    readSelfPlaces: readLiveAddressRefs,
  } satisfies InForceSeedOptions;
}
