import { runWithinLimit } from '../act/run-within-limit.ts';
import type { ReadAct, WebModule } from '../modules/types.ts';
import type { NixieClient } from '../types.ts';

const LIMIT_MS = 2000;

// What a lock would end, one sentence for each module that has something. One that fails or takes
// too long says nothing, because you may be locking this browser in a hurry.
export async function readLockWarnings(
  nixie: Pick<NixieClient, 'startTimer'>,
  modules: readonly WebModule<string>[],
  read: ReadAct,
): Promise<readonly string[]> {
  const answers = await Promise.allSettled(
    modules.map((module) =>
      runWithinLimit(
        nixie,
        { operation: `${module.name}.describe-lock`, limitMs: LIMIT_MS },
        () => module.describeLock?.(read) ?? Promise.resolve(null),
      ),
    ),
  );

  return answers.flatMap((answer) =>
    answer.status === 'fulfilled' && answer.value !== null ? [answer.value] : [],
  );
}
