#!/usr/bin/env bun
import { systemClock } from '@zgeoff/std';
import { runBackupCommand } from './run-backup-command.ts';
import { startRestic } from './start-restic.ts';

process.exitCode = await runBackupCommand({
  argv: process.argv.slice(2),
  env: process.env,
  clock: systemClock,
  openStop,
  print: (line) => {
    console.log(line);
  },
  startRestic,
});

function openStop(): AbortSignal {
  const stopping = new AbortController();

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      stopping.abort();
    });
  }

  return stopping.signal;
}
