import { mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { getStepEnv } from '../lib/get-step-env.ts';
import { formatTaggedImage } from './format-tagged-image.ts';
import { packNpmPackage } from './pack-npm-package.ts';

const NPM_FOLDERS = ['deploy/pulumi-k8s', 'libs/contract'];

// Packs what a release publishes to npm. The job that publishes takes the tarballs, so no build runs
// beside a credential.
async function runCLI(): Promise<void> {
  const version = getStepEnv(process.env, 'VERSION');
  const outputPath = getStepEnv(process.env, 'TARBALLS');
  const backupImage = formatTaggedImage(getStepEnv(process.env, 'BACKUP'), version);

  for (const folder of NPM_FOLDERS) {
    const packagePath = join(outputPath, basename(folder));

    await mkdir(packagePath, { recursive: true });

    const tarball = await packNpmPackage({ folder, version, outputPath: packagePath, backupImage });

    console.log(`packed ${tarball}`);
  }
}

await runCLI();
