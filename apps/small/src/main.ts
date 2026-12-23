#!/usr/bin/env bun
import { watchProcessFaults } from '@heynixie/logger';
import { systemClock } from '@zgeoff/std';
import { runSmallCommand } from './run-small-command.ts';

const stopRequested = new Promise<void>((resolve) => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      resolve();
    });
  }
});

watchProcessFaults({ process, print, clock: systemClock });

process.exitCode = await runSmallCommand({
  argv: process.argv.slice(2),
  env: process.env,
  fetch,
  clock: systemClock,
  ids: {
    uuid: () => crypto.randomUUID(),
    bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  },
  print,
  stopRequested,
});

process.exit();

function print(line: string): void {
  console.log(line);
}
