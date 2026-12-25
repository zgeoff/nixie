import { expect, test } from 'bun:test';
import { buildCreateArgv } from './build-create-argv.ts';

test('it creates a container with no network, a read-only root, no capability and the limits', () => {
  const argv = buildCreateArgv(
    { name: 'nixie-sandbox-garden', label: 'nixie.sandboxes.id=garden' },
    { image: 'garden@sha256:1234', limits: { vcpus: 1, memoryMiB: 256, diskMiB: 32 } },
    null,
  );

  expect(argv).toStrictEqual([
    'create',
    '--name',
    'nixie-sandbox-garden',
    '--label',
    'nixie.sandboxes.id=garden',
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

test('it runs execs as root with only the powers to chown, switch user and signal, and the writable paths, for a root profile', () => {
  const argv = buildCreateArgv(
    { name: 'nixie-sandbox-orchard', label: 'nixie.sandboxes.id=orchard' },
    { image: 'orchard@sha256:5678', limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 } },
    { writablePaths: ['/work', '/opt/nixie'] },
  );

  expect(argv).toStrictEqual([
    'create',
    '--name',
    'nixie-sandbox-orchard',
    '--label',
    'nixie.sandboxes.id=orchard',
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,size=1024m,mode=1777',
    '--tmpfs',
    '/work:rw,nosuid,nodev,size=1024m',
    '--tmpfs',
    '/opt/nixie:rw,nosuid,nodev,size=1024m',
    '--cap-drop',
    'ALL',
    '--cap-add',
    'CHOWN',
    '--cap-add',
    'SETUID',
    '--cap-add',
    'SETGID',
    '--cap-add',
    'KILL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '256',
    '--memory',
    '512m',
    '--memory-swap',
    '512m',
    '--cpus',
    '1',
    '--user',
    '0:0',
    '--workdir',
    '/tmp',
    '--init',
    '--entrypoint',
    'sleep',
    'orchard@sha256:5678',
    'infinity',
  ]);
});

test('it gives a machine every power inside it, and still no network', () => {
  const argv = buildCreateArgv(
    { name: 'nixie-sandbox-meadow', label: 'nixie.sandboxes.id=meadow' },
    { image: 'meadow@sha256:9012', limits: { vcpus: 2, memoryMiB: 2048, diskMiB: 4096 } },
    'machine',
  );

  expect(argv).toStrictEqual([
    'create',
    '--name',
    'nixie-sandbox-meadow',
    '--label',
    'nixie.sandboxes.id=meadow',
    '--network',
    'none',
    '--privileged',
    '--memory',
    '2048m',
    '--memory-swap',
    '2048m',
    '--cpus',
    '2',
    '--user',
    '0:0',
    '--init',
    '--entrypoint',
    'sleep',
    'meadow@sha256:9012',
    'infinity',
  ]);
});
