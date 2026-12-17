#!/usr/bin/env bun
import { systemIDs } from '@heynixie/nixie';
import { systemClock } from '@zgeoff/std';
import { buildImportPlan } from './build-import-plan.ts';
import { runCLI } from './run-cli.ts';

// The code is set, never forced, so a pipe gets all of stdout.
process.exitCode = await runCLI(
  process.argv.slice(2),
  process.env,
  buildImportPlan({ clock: systemClock, ids: systemIDs }),
  {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  },
);
