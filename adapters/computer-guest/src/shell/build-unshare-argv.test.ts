import { expect, test } from 'bun:test';
import { buildNamespacedArgv, buildUnshareArgv } from './build-unshare-argv.ts';

function setupTest() {
  return { script: '/opt/nixie/bridge.js', socketPath: '/run/nixie-computer/proxy.sock' };
}

test('it puts a command in new user, network, process and mount namespaces, with its own /proc that it cannot take away, behind the bridge to the proxy', () => {
  const ctx = setupTest();

  expect(buildUnshareArgv(ctx, ['bash', '-lc', 'ls'], 'closed')).toStrictEqual([
    'unshare',
    '--user',
    '--map-root-user',
    '--net',
    '--pid',
    '--mount',
    '--mount-proc',
    '--fork',
    '--kill-child',
    'sh',
    '-c',
    'ip link set lo up && exec unshare --user --map-root-user --mount "$@"',
    'sh',
    process.execPath,
    '--no-env-file',
    '--config=/dev/null',
    '/opt/nixie/bridge.js',
    '/run/nixie-computer/proxy.sock',
    '3128',
    'closed',
    'bash',
    '-lc',
    'ls',
  ]);
});

test('it starts a command as the terminal account, with the namespaces made after the drop to its user', () => {
  const ctx = setupTest();
  const argv = buildNamespacedArgv({ wrap: (inner) => ['as-terminal', ...inner] }, ctx, ['bash']);

  expect(argv.slice(0, 3)).toStrictEqual(['as-terminal', 'unshare', '--user']);
});

test('it tells the bridge to pass its standard input to the shell of the terminal app', () => {
  const ctx = setupTest();
  const argv = buildUnshareArgv(ctx, ['bash', '-l'], 'inherit');

  expect(argv.slice(-5)).toStrictEqual([
    '/run/nixie-computer/proxy.sock',
    '3128',
    'inherit',
    'bash',
    '-l',
  ]);
});
