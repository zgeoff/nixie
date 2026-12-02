import { appendFileSync } from 'node:fs';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';
import { isSDKVersionChanged } from './is-sdk-version-changed.ts';

// A pull request run checks out the merge commit, whose first parent is the base branch's tip, so
// a diff against it holds exactly what the pull request changes.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('read-sdk-change.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const outputPath = getStepEnv(process.env, 'GITHUB_OUTPUT');
  const summaryPath = getStepEnv(process.env, 'GITHUB_STEP_SUMMARY');

  const diff =
    await $`git diff --unified=0 --no-renames HEAD^1 HEAD -- package.json bun.lock`.text();

  const changed = isSDKVersionChanged(diff);

  writeStepValues(outputPath, { changed: String(changed) });

  const summary = changed
    ? 'The pull request changes the Agent SDK version, so the contract suite runs.\n'
    : 'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n';

  appendFileSync(summaryPath, summary);
}

if (import.meta.main) {
  await runCLI();
}
