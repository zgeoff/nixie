import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startRestic } from '../start-restic';
import { createStubRestic } from '../test-utils/create-stub-restic';
import type { ResticStart } from './run-restic';
import { runRestic } from './run-restic';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-run-restic-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const restic = await createStubRestic(directory);

  return { directory, restic };
}

test('it hands restic the password in its environment, never in its arguments, and keeps the cache off', async () => {
  const ctx = await setupTest();

  const calls = join(ctx.directory, 'calls.jsonl');

  const result = await runRestic(
    { restic: ctx.restic, backendEnv: { STUB_RESTIC_LOG: calls }, startRestic },
    { repository: join(ctx.directory, 'keys'), password: 'key-pass' },
    { args: ['init'] },
  );

  const logged = await Bun.file(calls).text();

  expect(result).toStrictEqual({ exitCode: 0, stdout: '', stderr: '' });

  expect(logged).toBe(
    `${JSON.stringify({ repository: join(ctx.directory, 'keys'), args: ['--no-cache', 'init'], hasPassword: true })}\n`,
  );
});

test('it starts restic through the starter it is given, and reads its streams and exit code', async () => {
  const starts: ResticStart[] = [];

  const result = await runRestic(
    {
      restic: '/opt/restic',
      backendEnv: { AWS_REGION: 'eu-west-2' },
      startRestic: (start) => {
        starts.push(start);

        return {
          stdout: new Blob(['listed']).stream(),
          stderr: new Blob(['warned']).stream(),
          exited: Promise.resolve(3),
        };
      },
    },
    { repository: '/srv/keys', password: 'key-pass' },
    { args: ['backup', '--stdin'], stdin: '/srv/keys.db' },
  );

  expect({ result, starts }).toStrictEqual({
    result: { exitCode: 3, stdout: 'listed', stderr: 'warned' },
    starts: [
      {
        command: ['/opt/restic', '--no-cache', 'backup', '--stdin'],
        env: {
          AWS_REGION: 'eu-west-2',
          RESTIC_REPOSITORY: '/srv/keys',
          RESTIC_PASSWORD: 'key-pass',
        },
        stdinPath: '/srv/keys.db',
      },
    ],
  });
});
