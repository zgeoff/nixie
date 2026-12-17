#!/usr/bin/env bun
import { runNixieCommand } from './run-nixie-command.ts';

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
});

process.exit();
