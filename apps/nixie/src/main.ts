#!/usr/bin/env bun
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runNixieCommand } from './run-nixie-command.ts';
import { openImpdRuntime } from './start/open-impd-runtime.ts';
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
  readText: (path) => readFile(path, 'utf8'),
  openRuntime: openImpdRuntime,

  // The program that sends the model's requests, which each build of the command writes beside it.
  readGuestScript: () => readFile(join(import.meta.dir, 'model-guest.js')),
});

process.exit();

function print(line: string): void {
  console.log(line);
}
