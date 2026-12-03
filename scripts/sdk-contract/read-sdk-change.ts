import { appendFileSync } from 'node:fs';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';
import { buildSDKChangeReport } from './build-sdk-change-report.ts';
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
  const repository = getStepEnv(process.env, 'GITHUB_REPOSITORY');
  const headRepository = getStepEnv(process.env, 'HEAD_REPOSITORY');

  const diff =
    await $`git diff --unified=0 --no-renames HEAD^1 HEAD -- package.json bun.lock`.text();

  const report = buildSDKChangeReport({
    isVersionChanged: isSDKVersionChanged(diff),
    isFork: headRepository !== repository,
  });

  writeStepValues(outputPath, { run: String(report.shouldRun) });
  appendFileSync(summaryPath, report.summary);

  if (report.warning !== null) {
    console.log(`::warning title=SDK contract suite skipped::${report.warning}`);
  }
}

if (import.meta.main) {
  await runCLI();
}
