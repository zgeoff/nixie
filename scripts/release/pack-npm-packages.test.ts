import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import manifest from '../../.release-please-manifest.json';

test('it leaves the tarballs alone in the folder, and names each with its checksum', async () => {
  const folder = createTempDir('nixie-pack-all').path;
  const tarballsPath = join(folder, 'tarballs');
  const outputPath = join(folder, 'output');

  const result = await run([process.execPath, join(import.meta.dir, 'pack-npm-packages.ts')], {
    env: {
      TARBALLS: tarballsPath,
      BACKUP: `ghcr.io/example/nixie-backup@sha256:${'4'.repeat(64)}`,
      GITHUB_OUTPUT: outputPath,
    },
  });

  expect({ exitCode: result.exitCode, stderr: result.stderr }).toStrictEqual({
    exitCode: 0,
    stderr: '',
  });

  const version = manifest['.'];
  const component = `pulumi-k8s/heynixie-pulumi-k8s-${version}.tgz`;
  const contract = `contract/heynixie-contract-${version}.tgz`;

  const readSHA256 = (file: string) =>
    new Bun.CryptoHasher('sha256').update(readFileSync(join(tarballsPath, file))).digest('hex');

  expect(readdirSync(tarballsPath, { recursive: true })).toIncludeSameMembers([
    'contract',
    'pulumi-k8s',
    component,
    contract,
  ]);

  const [release, packages = ''] = readFileSync(outputPath, 'utf8').split('\n');

  expect(release).toBe(`version=${version}`);

  const packed: unknown = JSON.parse(packages.replace('packed=', ''));

  expect(packed).toStrictEqual([
    {
      folder: 'deploy/pulumi-k8s',
      name: '@heynixie/pulumi-k8s',
      version,
      file: component,
      sha256: readSHA256(component),
    },
    {
      folder: 'libs/contract',
      name: '@heynixie/contract',
      version,
      file: contract,
      sha256: readSHA256(contract),
    },
  ]);
});
