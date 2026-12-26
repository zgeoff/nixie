import { expect, test } from 'bun:test';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createReadyImp } from '@impz/testing';
import { startHostImpd } from './start-host-impd.ts';

async function setupTest() {
  const imp = await startHostImpd();

  return { imp };
}

test("it runs the command with the exec's env, directory and input, and returns its output and code", async () => {
  const ctx = await setupTest();

  const folder = realpathSync(tmpdir());

  await ctx.imp.impd.seedImage('guest');

  await createReadyImp(ctx.imp.impd.client, { name: 'shed', image: 'guest' });

  const exec = await ctx.imp.port.openExec(
    'shed',
    ['sh', '-c', 'cat; echo "$CROP"; pwd >&2; exit 3'],
    { env: { CROP: 'peas' }, cwd: folder, killGraceMs: 1000 },
  );

  await exec.write(new TextEncoder().encode('sown '));
  await exec.closeStdin();

  const [stdout, stderr, exit] = await Promise.all([
    new Response(exec.stdout).text(),
    new Response(exec.stderr).text(),
    exec.exit,
  ]);

  expect({ stdout, stderr, code: exit.code }).toStrictEqual({
    stdout: 'sown peas\n',
    stderr: `${folder}\n`,
    code: 3,
  });
});

test('it sends the command the signal that reaches the exec', async () => {
  const ctx = await setupTest();

  await ctx.imp.impd.seedImage('guest');

  await createReadyImp(ctx.imp.impd.client, { name: 'shed', image: 'guest' });

  const exec = await ctx.imp.port.openExec('shed', ['cat'], { env: {}, killGraceMs: 1000 });

  await exec.started;

  exec.sendSignal('SIGINT');

  const exit = await exec.exit;

  expect(exit.signal).toBe('SIGINT');
});
