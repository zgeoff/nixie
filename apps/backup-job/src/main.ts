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
  watchStop: () => {
    const stop = new AbortController();

    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.once(signal, () => {
        stop.abort();
      });
    }

    return stop.signal;
  },
});
