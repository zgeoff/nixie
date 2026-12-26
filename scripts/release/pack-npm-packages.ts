import { appendFileSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import manifest from '../../.release-please-manifest.json';
import { getStepEnv } from '../lib/get-step-env.ts';
import { formatTaggedImage } from './format-tagged-image.ts';
import { packNpmPackage } from './pack-npm-package.ts';

const NPM_FOLDERS = ['deploy/pulumi-k8s', 'libs/contract'];

// Packs what a release publishes to npm, at the version of the tested commit. The job that publishes
// takes the tarballs, so no build runs beside a credential. TARBALLS gets the tarballs alone, and the
// step output `packed` names each one with its SHA-256, which that job checks.
async function runCLI(): Promise<void> {
  const version = manifest['.'];
  const tarballsPath = getStepEnv(process.env, 'TARBALLS');
  const backupImage = formatTaggedImage(getStepEnv(process.env, 'BACKUP'), version);
  const packed: PackedPackage[] = [];

  for (const folder of NPM_FOLDERS) {
    const outputPath = await mkdtemp(join(tmpdir(), 'nixie-pack-'));
    const tarball = await packNpmPackage({ folder, version, outputPath, backupImage });

    const file = join(basename(folder), basename(tarball));
    const path = join(tarballsPath, file);

    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(tarball, path);

    await rm(outputPath, { recursive: true });

    const sha256 = new Bun.CryptoHasher('sha256').update(readFileSync(path)).digest('hex');

    packed.push({ folder, name: await readName(folder), version, file, sha256 });
  }

  appendFileSync(
    getStepEnv(process.env, 'GITHUB_OUTPUT'),
    `version=${version}\npacked=${JSON.stringify(packed)}\n`,
  );
}

// The shape that the shared npm-publish workflow takes, whose file is relative to TARBALLS.
interface PackedPackage {
  readonly folder: string;
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly sha256: string;
}

async function readName(folder: string): Promise<string> {
  const source: unknown = await Bun.file(
    join(import.meta.dir, '../..', folder, 'package.json'),
  ).json();

  const name = isRecord(source) ? source['name'] : undefined;

  if (typeof name !== 'string') {
    throw new TypeError(`${folder}/package.json holds no name`);
  }

  return name;
}

if (import.meta.main) {
  await runCLI();
}
