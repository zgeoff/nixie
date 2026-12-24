import type { FeatureKit, Worker } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { COPY_KINDS } from './constants.ts';
import type { RequestCopies } from './create-request-copies.ts';
import { runCopiesUpkeep } from './run-copies-upkeep.ts';

const UPKEEP_EVERY_MS = 10 * 60_000;
const UPKEEP_BACK_OFF_MS = 10_000;

export function buildCopiesWorker(
  kit: FeatureKit<ModelsScope>,
  copies: RequestCopies,
): Worker<ModelsScope> {
  return kit.worker({
    name: 'remove-copies',
    everyMs: UPKEEP_EVERY_MS,
    backOffMs: UPKEEP_BACK_OFF_MS,

    // A forget runs in a pause, and copies grow old in one too.
    runsWhileHeld: true,
    wakesOn: { kinds: [COPY_KINDS.kept, COPY_KINDS.dropped], forgets: true },
    work: async (context) => {
      await runCopiesUpkeep(copies, context);

      return { nextAtMs: null };
    },
  });
}
