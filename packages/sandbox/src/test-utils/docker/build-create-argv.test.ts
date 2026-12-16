import { expect, test } from 'bun:test';
import { buildCreateArgv } from './build-create-argv.ts';

test('it creates a container with no network, a read-only root, no capability and the limits', () => {
  const argv = buildCreateArgv('nixie-sandbox-garden', {
    image: 'garden@sha256:1234',
    owner: 'model-guest',
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 32 },
    toolRoute: false,
  });

  expect(argv).toStrictEqual([
    'create',
    '--name',
    'nixie-sandbox-garden',
    '--label',
    'nixie.sandbox.owner=model-guest',
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=32m,mode=1777',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '256',
    '--memory',
    '256m',
    '--memory-swap',
    '256m',
    '--cpus',
    '1',
    '--user',
    '65534:65534',
    '--workdir',
    '/tmp',
    '--init',
    '--entrypoint',
    'sleep',
    'garden@sha256:1234',
    'infinity',
  ]);
});
