import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';

// The images and the model gateway binary of the run are the ones that the tested commit built, so
// they belong to the release only when release-please tagged that commit. A run that tags an older
// merge of a release PR ships nothing.
function runCLI(): void {
  const command = parseStepCommand('check-tested-commit.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const tagged = getStepEnv(process.env, 'TAGGED_SHA');
  const tested = getStepEnv(process.env, 'TESTED_SHA');

  if (tagged !== tested) {
    console.log(
      `::error::release-please tagged ${tagged || 'no commit'}, and this run tested ${tested}, so its images and binary are not the release's`,
    );

    process.exitCode = 1;
  }
}

if (import.meta.main) {
  runCLI();
}
