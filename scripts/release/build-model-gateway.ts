import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { buildGatewayCompileArgs } from '../../apps/model-gateway/src/build-gateway-compile-args.ts';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';

const outputDirectory = 'dist/model-gateway';
const binaryName = 'model-gateway-linux-x64';

// Builds the model gateway binary that a host pins by its sha256, and the SHA256SUMS that lists it.
// The release attaches both after it checks SHA256SUMS against the sha256 this script outputs.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('build-model-gateway.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const binaryPath = join(outputDirectory, binaryName);
  const sumsPath = join(outputDirectory, 'SHA256SUMS');

  mkdirSync(outputDirectory, { recursive: true });

  await $`bun ${buildGatewayCompileArgs('apps/model-gateway/src/main.ts', binaryPath)}`;

  const digest = hashFile(binaryPath);

  // the format sha256sum writes: the sha256, two spaces and the file name
  writeFileSync(sumsPath, `${digest}  ${binaryName}\n`);
  writeStepValues(getStepEnv(process.env, 'GITHUB_OUTPUT'), { 'sums-sha256': hashFile(sumsPath) });

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    `${binaryName} sha256: ${digest}\n`,
  );
}

function hashFile(path: string): string {
  return new Bun.CryptoHasher('sha256').update(readFileSync(path)).digest('hex');
}

if (import.meta.main) {
  await runCLI();
}
