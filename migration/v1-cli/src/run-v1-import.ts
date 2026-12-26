import { systemIDs } from '@heynixie/nixie';
import { systemClock } from '@zgeoff/std';
import { createImportPlan } from './create-import-plan.ts';
import { runCLI } from './run-cli.ts';
import type { ImportPlanParts } from './types.ts';

export interface V1ImportRun extends Pick<ImportPlanParts, 'build' | 'importers'> {
  // The command's own arguments, after the program and the script.
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}

// Imports a stopped v1 into a new store of the distribution that `build` makes, writes the report to
// stdout, and returns the exit code. Set that code, never force it, so a pipe gets all of stdout.
export function runV1Import(run: V1ImportRun): Promise<number> {
  return runCLI(
    run.args,
    run.env,
    (settings) =>
      createImportPlan(settings, {
        build: run.build,
        importers: run.importers,
        clock: systemClock,
        ids: systemIDs,
      }),
    {
      stdout: (text) => {
        process.stdout.write(text);
      },
      stderr: (text) => {
        process.stderr.write(text);
      },
    },
  );
}
