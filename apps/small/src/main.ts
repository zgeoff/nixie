#!/usr/bin/env bun
import { systemClock } from '@zgeoff/std';
import { runSmallCommand } from './run-small-command.ts';

const stopRequested = new Promise<void>((resolve) => {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      resolve();
    });
  }
});

process.exitCode = await runSmallCommand({
  argv: process.argv.slice(2),
  env: process.env,
  fetch,
  clock: systemClock,
  ids: {
    uuid: () => crypto.randomUUID(),
    bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  },
  print: (line) => {
    console.log(line);
  },
  stopRequested,
});

process.exit();
