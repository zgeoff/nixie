import { expect, test } from 'bun:test';
import { buildServeArgs } from './build-serve-args';

test('it serves from the boot files with no memory encoder', () => {
  const args = buildServeArgs({
    dataDir: '/boot/data',
    configPath: '/boot/config.yaml',
    manifestPath: '/boot/manifest.json',
    sopsPath: '/boot/secrets.sops.yaml',
    deploymentKey: 'a deployment key',
  });

  expect(args).toStrictEqual([
    'serve',
    '--config',
    '/boot/config.yaml',
    '--manifest',
    '/boot/manifest.json',
    '--sops',
    '/boot/secrets.sops.yaml',
    '--encoder',
    '',
  ]);
});
