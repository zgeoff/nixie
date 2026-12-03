import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';

// The packages that a release publishes: the Kubernetes component and the API contract.
const packageFolders = ['deploy/pulumi-k8s', 'libs/contract'] as const;
const tarballFolder = 'dist/npm-packages';

// Packs each package at the release's version, in a job that holds no credential, and gives the
// publish job each tarball's name, file and sha256 as the step output `packed`.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('pack-npm-packages.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const version = getStepEnv(process.env, 'VERSION');
  const outputPath = resolve(tarballFolder);
  const packed: { name: string; file: string; sha256: string }[] = [];

  for (const folder of packageFolders) {
    const before = new Set(readTarballs(outputPath));

    await $`bash scripts/release/pack-npm-package.sh ${folder} ${version} ${outputPath}`;

    const file = readTarballs(outputPath).find((candidate) => !before.has(candidate));

    if (file === undefined) {
      throw new Error(`packing ${folder} left no tarball in ${outputPath}`);
    }

    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const name = isRecord(manifest) ? manifest['name'] : undefined;

    if (typeof name !== 'string') {
      throw new TypeError(`${folder}/package.json holds no name`);
    }

    const sha256 = new Bun.CryptoHasher('sha256')
      .update(readFileSync(join(outputPath, file)))
      .digest('hex');

    packed.push({ name, file, sha256 });
  }

  writeStepValues(getStepEnv(process.env, 'GITHUB_OUTPUT'), { packed: JSON.stringify(packed) });

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    packed.map((entry) => `${entry.file} sha256: ${entry.sha256}\n`).join(''),
  );
}

function readTarballs(path: string): readonly string[] {
  try {
    return readdirSync(path).filter((file) => file.endsWith('.tgz'));
  } catch {
    return [];
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

if (import.meta.main) {
  await runCLI();
}
