import { collectClientFailures } from './collect-client-failures.ts';
import type { RecipeObservations } from './types.ts';

// Returns one line per expectation the recipe missed, and none when it met them all.
export function collectRecipeFailures(seen: RecipeObservations): string[] {
  const failures = Object.entries(seen.steps)
    .filter(([, run]) => run.exitCode !== 0)
    .map(([step, run]) => `${step} exited ${String(run.exitCode)}: ${run.output}`);

  const { operations, ...served } = seen.served;

  if (typeof operations === 'object' && operations !== null) {
    failures.push(...collectClientFailures({ ...served, operations }));
  } else {
    failures.push(`a signed-in device got ${String(operations)}, not its operations`);
  }

  if (seen.second.exitCode === 0 || !seen.second.output.includes('nixie.start_refused')) {
    failures.push(`a second nixie on the same data was not refused: ${seen.second.output}`);
  }

  if (!seen.hasShipped) {
    failures.push('no backup reached the storage');
  }

  if (seen.heldPasswords.length > 0) {
    failures.push("nixie's container holds a password of the backup's storage");
  }

  if (!Bun.deepEquals(seen.keptOperations, operations)) {
    failures.push('a restart signed the device out');
  }

  if (seen.endedSession !== 401) {
    failures.push('the restore left a session of before it signed in');
  }

  if (seen.fetchedCopies !== '') {
    failures.push(`a fetched backup stayed after it was deleted: ${seen.fetchedCopies}`);
  }

  return failures;
}
