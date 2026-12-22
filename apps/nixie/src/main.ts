#!/usr/bin/env bun
import { runNixieCommand } from './run-nixie-command.ts';
import { openImpdRuntime } from './start/open-impd-runtime.ts';
import { readGuestScript } from './start/read-guest-script.ts';

const stopRequested = new Promise<void>((resolve) => {
  process.once('SIGINT', () => {
    resolve();
  });

  process.once('SIGTERM', () => {
    resolve();
  });
});

process.exitCode = await runNixieCommand({
  argv: process.argv.slice(2),
  env: process.env,
  fetch,
  print: (line) => {
    console.log(line);
  },
  stopRequested,
  openRuntime: openImpdRuntime,
  readGuestScript,
});

process.exit();
