#!/usr/bin/env bun
import { runNixieCommand } from './run-nixie-command.ts';
import { openImpdRuntime } from './start/open-impd-runtime.ts';
import { readGuestScript } from './start/read-guest-script.ts';
import { watchNixieFaults } from './start/watch-nixie-faults.ts';

const stopRequested = new Promise<void>((resolve) => {
  process.once('SIGINT', () => {
    resolve();
  });

  process.once('SIGTERM', () => {
    resolve();
  });
});

watchNixieFaults({ process, print });

process.exitCode = await runNixieCommand({
  argv: process.argv.slice(2),
  env: process.env,
  fetch,
  print,
  stopRequested,
  openRuntime: openImpdRuntime,
  readGuestScript,
});

process.exit();

function print(line: string): void {
  console.log(line);
}
