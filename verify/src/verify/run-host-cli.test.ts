import { expect, test } from 'bun:test';
import { runHostCLI } from './run-host-cli.ts';

test('it fails with the reason that nixie printed for a refusal', async () => {
  const running = runHostCLI(
    {
      endpoints: { cli: '/opt/nixie/cli.ts', db: '/var/lib/nixie/nixie.db' },
      exec: () =>
        Promise.resolve({
          exitCode: 1,
          stdout: 'refused folder-exists: name a new folder\n',
          stderr: '',
        }),
    },
    ['backup', '--to', '/var/lib/nixie/monday'],
  );

  await expect(running).rejects.toThrow(
    'nixie backup --to /var/lib/nixie/monday exited 1: refused folder-exists: name a new folder',
  );
});
