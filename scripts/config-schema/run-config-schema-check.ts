import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parsePullRequestEvent } from '../lib/parse-pull-request-event.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { runIntoSummary } from '../lib/run-into-summary.ts';
import { runProgram } from '../run-program.ts';

// Checks the pull request's config schema against its base's; a base with no schema leaves nothing
// to compare, and off a pull request the check passes. The title comes from the run's event, so
// a title edit needs a pushed commit (docs/runbooks/releasing.md).
async function runCLI(): Promise<void> {
  const command = parseStepCommand('run-config-schema-check.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const summaryPath = getStepEnv(process.env, 'GITHUB_STEP_SUMMARY');

  if (getStepEnv(process.env, 'GITHUB_EVENT_NAME') !== 'pull_request') {
    appendFileSync(summaryPath, 'No pull request, so there is no base to compare with.\n');

    return;
  }

  const pullRequest = parsePullRequestEvent(
    readFileSync(getStepEnv(process.env, 'GITHUB_EVENT_PATH'), 'utf8'),
  );

  const base = pullRequest.base;
  const title = pullRequest.title;
  const check = ['bun', 'apps/server/src/run-config-schema-check.ts'];

  const io = {
    runCommand: (argv: readonly string[]) =>
      runProgram(argv, { cwd: process.cwd(), env: process.env }),
    writeOutput: (text: string) => process.stdout.write(text),
    writeError: (text: string) => process.stderr.write(text),
    appendSummary: (text: string) => {
      appendFileSync(summaryPath, text);
    },
  };

  const shown = await $`git show ${`origin/${base}:apps/server/config.schema.json`}`
    .nothrow()
    .quiet();

  if (shown.exitCode !== 0) {
    process.exitCode = runIntoSummary([...check, '--title', title], io);

    return;
  }

  const basePath = join(getStepEnv(process.env, 'RUNNER_TEMP'), 'base-config.schema.json');

  writeFileSync(basePath, shown.stdout);

  process.exitCode = runIntoSummary(
    [...check, '--released', basePath, '--last-tag', base, '--title', title],
    io,
  );
}

if (import.meta.main) {
  await runCLI();
}
