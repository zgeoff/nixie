import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';
import { npmPackageFolders } from './npm-package-folders.ts';

// Packs each package at the version that the tested commit's release manifest holds, in a job that
// holds no credential, and gives the shared npm-publish workflow each tarball's folder, name,
// version, file (relative to TARBALLS) and sha256 as the step output `packed`.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('pack-npm-packages.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const version = readManifestVersion(readFileSync('.release-please-manifest.json', 'utf8'));
  const tarballPath = resolve(getStepEnv(process.env, 'TARBALLS'));
  const packed: PackedPackage[] = [];

  for (const folder of npmPackageFolders) {
    const outputPath = join(tarballPath, basename(folder));

    await $`bash scripts/release/pack-npm-package.sh ${folder} ${version} ${outputPath}`;

    const [tarball] = readTarballs(outputPath);

    if (tarball === undefined) {
      throw new Error(`packing ${folder} left no tarball in ${outputPath}`);
    }

    const manifest: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const name = isRecord(manifest) ? manifest['name'] : undefined;

    if (typeof name !== 'string') {
      throw new TypeError(`${folder}/package.json holds no name`);
    }

    const file = `${basename(folder)}/${tarball}`;

    const sha256 = new Bun.CryptoHasher('sha256')
      .update(readFileSync(join(tarballPath, file)))
      .digest('hex');

    packed.push({ folder, name, version, file, sha256 });
  }

  writeStepValues(getStepEnv(process.env, 'GITHUB_OUTPUT'), { packed: JSON.stringify(packed) });

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'),
    packed.map((entry) => `${entry.file} sha256: ${entry.sha256}\n`).join(''),
  );
}

interface PackedPackage {
  readonly folder: string;
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly sha256: string;
}

function readManifestVersion(text: string): string {
  const manifest: unknown = JSON.parse(text);
  const version = isRecord(manifest) ? manifest['.'] : undefined;

  if (typeof version !== 'string') {
    throw new TypeError('.release-please-manifest.json holds no version for the root package');
  }

  return version;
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
