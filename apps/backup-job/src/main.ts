#!/usr/bin/env bun
import { systemClock } from '@zgeoff/std';
import { runBackupCommand } from './run-backup-command.ts';
import { startRestic } from './start-restic.ts';

process.exitCode = await runBackupCommand({
  argv: process.argv.slice(2),
  env: process.env,
  clock: systemClock,
  print: (line) => {
    console.log(line);
  },
  startRestic,
});
