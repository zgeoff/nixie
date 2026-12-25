import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { $ } from 'bun';
import { packNpmPackage } from './pack-npm-package.ts';

test('it packs the Kubernetes component with its types and the backup image of its release', async () => {
  const outputPath = createTempDir('nixie-pack').path;
  const backupImage = `ghcr.io/example/nixie-backup:1.2.3@sha256:${'4'.repeat(64)}`;

  const tarball = await packNpmPackage({
    folder: 'deploy/pulumi-k8s',
    version: '1.2.3',
    outputPath,
    backupImage,
  });

  const listed = await $`tar -tzf ${tarball}`.text();
  const code = await $`tar -xzOf ${tarball} package/dist/index.js`.text();
  const types = await $`tar -xzOf ${tarball} package/dist/index.d.ts`.text();

  expect(tarball).toBe(join(outputPath, 'heynixie-pulumi-k8s-1.2.3.tgz'));
  expect(listed.split('\n').filter((file) => /(?<!\.d)\.ts$|test/u.test(file))).toStrictEqual([]);
  expect(code).toInclude(backupImage);
  expect(types).toInclude("from './create-nixie.js'");
});

test.each(['deploy/pulumi-k8s', 'libs/contract'])('it packs the README of %s', async (folder) => {
  const tarball = await packNpmPackage({
    folder,
    version: '1.2.3',
    outputPath: createTempDir('nixie-pack').path,
    backupImage: 'ghcr.io/example/nixie-backup:1.2.3',
  });

  const packed = await $`tar -xzOf ${tarball} package/README.md`.text();
  const written = await Bun.file(join(import.meta.dir, '../..', folder, 'README.md')).text();

  expect(packed).toBe(written);
});

test('it packs the contract of the API, which needs nothing of the repository', async () => {
  const tarball = await packNpmPackage({
    folder: 'libs/contract',
    version: '1.2.3',
    outputPath: createTempDir('nixie-pack').path,
    backupImage: 'ghcr.io/example/nixie-backup:1.2.3',
  });

  const manifest: unknown = await $`tar -xzOf ${tarball} package/package.json`.json();

  expect(manifest).toMatchObject({
    name: '@heynixie/contract',
    version: '1.2.3',
    dependencies: { '@orpc/client': expect.any(String), zod: expect.any(String) },
  });
});
