import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { buildGatewayCompileArgs } from '../../apps/model-gateway/src/build-gateway-compile-args.ts';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';

const outputDirectory = 'dist/model-gateway';

// Builds the model gateway binary that a host runs outside a container and pins by its sha256. The
// release attaches this build and never compiles it again.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('build-model-gateway.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const binaryPath = join(outputDirectory, 'model-gateway-linux-x64');

  mkdirSync(outputDirectory, { recursive: true });

  await $`bun ${buildGatewayCompileArgs('apps/model-gateway/src/main.ts', binaryPath)}`;

  const digest = new Bun.CryptoHasher('sha256').update(readFileSync(binaryPath)).digest('hex');

  writeStepValues(getStepEnv(process.env, 'GITHUB_OUTPUT'), { sha256: digest });

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    `model-gateway-linux-x64 sha256: ${digest}\n`,
  );
}

if (import.meta.main) {
  await runCLI();
}
