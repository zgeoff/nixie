import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { buildSuiteVerdict } from './build-suite-verdict.ts';

// The lane's own output stays in the step's log, because the runbook sends a reader there for the
// probes that failed.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('run-contract-suite.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const summaryPath = getStepEnv(process.env, 'GITHUB_STEP_SUMMARY');
  const reportPath = join(getStepEnv(process.env, 'RUNNER_TEMP'), 'sdk-contract-junit.xml');

  const lane =
    await $`bun run test:model-api --reporter=junit ${`--reporter-outfile=${reportPath}`}`.nothrow();

  const report = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : null;
  const verdict = buildSuiteVerdict(lane.exitCode, report);

  if (verdict.error !== null) {
    console.log(`::error title=SDK contract suite proved nothing::${verdict.error}`);

    appendFileSync(summaryPath, `${verdict.error}\n`);
  }

  process.exitCode = verdict.exitCode;
}

if (import.meta.main) {
  await runCLI();
}
