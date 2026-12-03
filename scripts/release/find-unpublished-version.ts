import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { writeStepValues } from '../lib/write-step-values.ts';
import { npmPackageFolders } from './npm-package-folders.ts';

// Reads the version that the tested commit's release manifest holds, and says as the step output
// `needed` whether npm lacks it for a package that npm already holds, so the next passed push run
// retries a failed publish. A package that npm holds no version of yet is skipped.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('find-unpublished-version.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const version = readManifestVersion(readFileSync('.release-please-manifest.json', 'utf8'));
  let needed = false;

  for (const folder of npmPackageFolders) {
    const name = readPackageName(readFileSync(join(folder, 'package.json'), 'utf8'));

    const known = await $`npm view ${name} name`.nothrow().quiet();

    if (known.exitCode !== 0) {
      if (known.stderr.toString().includes('E404')) {
        continue;
      }

      console.error(known.stderr.toString());

      process.exitCode = 1;

      return;
    }

    const published = await $`npm view ${`${name}@${version}`} version`.nothrow().quiet();

    if (published.stdout.toString().trim() !== version) {
      needed = true;
    }
  }

  writeStepValues(getStepEnv(process.env, 'GITHUB_OUTPUT'), {
    version,
    needed: String(needed),
  });

  const summary = needed ? `npm lacks ${version}\n` : `npm holds ${version} already\n`;

  appendFileSync(getStepEnv(process.env, 'GITHUB_STEP_SUMMARY'), summary);
}

function readManifestVersion(text: string): string {
  const manifest: unknown = JSON.parse(text);
  const version = isRecord(manifest) ? manifest['.'] : undefined;

  if (typeof version !== 'string') {
    throw new TypeError('.release-please-manifest.json holds no version for the root package');
  }

  return version;
}

function readPackageName(text: string): string {
  const manifest: unknown = JSON.parse(text);
  const name = isRecord(manifest) ? manifest['name'] : undefined;

  if (typeof name !== 'string') {
    throw new TypeError('a package.json holds no name');
  }

  return name;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

if (import.meta.main) {
  await runCLI();
}
