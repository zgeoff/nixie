import { appendFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';

// Attaches the binary that the run's build job made, after checking the sha256 that the job gave.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('publish-model-gateway.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const tag = getStepEnv(process.env, 'TAG');
  const binaryPath = getStepEnv(process.env, 'BINARY');
  const expected = getStepEnv(process.env, 'EXPECTED_SHA256');

  const digest = new Bun.CryptoHasher('sha256').update(readFileSync(binaryPath)).digest('hex');

  if (digest !== expected) {
    console.log(
      `::error::${binaryPath} has the sha256 ${digest}, and its build job gave ${expected}`,
    );

    process.exitCode = 1;

    return;
  }

  // a re-run uploads the binary only when the release lacks it, and never replaces an asset that a
  // person or another run attached
  const held = await $`gh release view ${tag} --json assets --jq ${'.assets[].name'}`.text();

  if (!held.split('\n').includes(basename(binaryPath))) {
    await $`gh release upload ${tag} ${binaryPath}`;
  }

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    `model-gateway-linux-x64 sha256: ${digest}\n`,
  );
}

if (import.meta.main) {
  await runCLI();
}
