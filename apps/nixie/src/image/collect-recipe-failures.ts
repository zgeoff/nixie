import { parseLogLines } from '@heynixie/logger';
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

  if (
    seen.second.exitCode !== 1 ||
    !parseLogLines(seen.second.output).some(
      (line) => line.event === 'nixie.start_refused' && line['reason'] === 'already-running',
    )
  ) {
    failures.push(`a second nixie on the same data was not refused: ${seen.second.output}`);
  }

  if (!Bun.deepEquals(seen.keptOperations, operations)) {
    failures.push('a restart signed the device out');
  }

  return failures;
}
