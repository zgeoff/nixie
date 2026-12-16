#!/usr/bin/env bun
import { buildNixieFeatures, openNixieKeyRing } from '@heynixie/nixie';
import { v1Conversation } from '@heynixie/v1-conversation';
import { runImport } from '@heynixie/v1-import';
import { v1Notebook } from '@heynixie/v1-notebook';
import { v1Reminders } from '@heynixie/v1-reminders';
import { parseCLIArgs, usage } from './parse-cli-args.ts';

// Exit 0: imported and activated. Exit 2: refused, with every reason on stdout as JSON and nothing
// at the target. Exit 64: bad arguments. Exit 1: an unexpected failure, on stderr. The exit code is
// set, never forced, so a pipe receives all of stdout.
const parsed = parseCLIArgs(process.argv.slice(2));

if (parsed.kind === 'invalid') {
  process.stderr.write(`${parsed.issue}\n${usage}\n`);

  process.exitCode = 64;
} else {
  const outcome = await runImport(parsed.options, [v1Reminders(), v1Notebook(), v1Conversation()], {
    features: buildNixieFeatures(),
    openKeyRing: openNixieKeyRing,
  });

  const exitCode = outcome.kind === 'imported' ? 0 : 2;

  process.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);

  process.exitCode = exitCode;
}
