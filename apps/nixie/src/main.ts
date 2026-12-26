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

  // The programs that sandboxes run, which each build of the command writes beside it.
  readGuestScript: (program) => readFile(join(import.meta.dir, `${program}.js`)),
});

process.exit();

function print(line: string, stream?: 'stderr'): void {
  if (stream === 'stderr') {
    console.error(line);

    return;
  }

  console.log(line);
}
