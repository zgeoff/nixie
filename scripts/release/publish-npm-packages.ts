import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { parsePackedPackages } from './parse-packed-packages.ts';

// Publishes each tarball that the pack job made, after checking its sha256 against the one the pack
// job gave. It runs no package script while it holds the OIDC token. A version that npm holds is
// skipped, and so is a package that npm holds no version of yet, which trusted publishing needs.
async function runCLI(): Promise<void> {
  const command = parseStepCommand('publish-npm-packages.ts', [], process.argv.slice(2));

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const version = getStepEnv(process.env, 'VERSION');
  const folder = getStepEnv(process.env, 'TARBALLS');
  const summaryPath = getStepEnv(process.env, 'GITHUB_STEP_SUMMARY');

  for (const entry of parsePackedPackages(getStepEnv(process.env, 'PACKED'))) {
    const tarball = join(folder, entry.file);

    const digest = new Bun.CryptoHasher('sha256').update(readFileSync(tarball)).digest('hex');

    if (digest !== entry.sha256) {
      console.log(
        `::error::${entry.file} has the sha256 ${digest}, and its pack job gave ${entry.sha256}`,
      );

      process.exitCode = 1;

      return;
    }

    const known = await $`npm view ${entry.name} name`.nothrow().quiet();

    if (known.exitCode !== 0) {
      if (known.stderr.toString().includes('E404')) {
        console.log(
          `::warning::npm holds no ${entry.name} yet, so the release publishes nothing. Create the package on npm and add this workflow as its trusted publisher.`,
        );

        continue;
      }

      console.error(known.stderr.toString());

      process.exitCode = 1;

      return;
    }

    const published = await $`npm view ${`${entry.name}@${version}`} version`.nothrow().quiet();

    if (published.stdout.toString().trim() === version) {
      console.log(`${entry.name}@${version} is on npm already`);
      continue;
    }

    await $`npm publish ${tarball} --provenance --access public --ignore-scripts`;

    appendFileSync(summaryPath, `${entry.name}@${version} published\n`);
  }
}

if (import.meta.main) {
  await runCLI();
}
