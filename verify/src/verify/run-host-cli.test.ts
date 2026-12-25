import { expect, test } from 'bun:test';
import { runHostCLI } from './run-host-cli.ts';

test('it fails with the reason that nixie printed for a refusal', async () => {
  const running = runHostCLI(
    {
      endpoints: { cli: '/opt/nixie/cli.ts', db: '/var/lib/nixie/nixie.db' },
      exec: () =>
        Promise.resolve({
          exitCode: 1,
          stdout: 'refused set-waits: set 4 still waits for the backup job\n',
          stderr: '',
        }),
    },
    ['stage-backup'],
  );

  await expect(running).rejects.toThrow(
    'nixie stage-backup exited 1: refused set-waits: set 4 still waits for the backup job',
  );
});
