import { expect, test } from 'bun:test';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { startHostImpd } from './start-host-impd.ts';

async function setupTest() {
  const imp = await startHostImpd();

  await imp.impd.seedImage('guest');
  await imp.impd.client.imps.create({ name: 'shed', image: 'guest' });

  return {
    openExec: (argv: readonly string[], cwd: string) =>
      imp.port.openExec('shed', argv, { env: { CROP: 'peas' }, cwd, killGraceMs: 1000 }),
  };
}

test("it runs the command with the exec's env, directory and input, and returns its output and code", async () => {
  const ctx = await setupTest();

  const folder = realpathSync(tmpdir());

  const exec = await ctx.openExec(['sh', '-c', 'cat; echo "$CROP"; pwd >&2; exit 3'], folder);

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
  const exec = await ctx.openExec(['cat'], tmpdir());

  await exec.started;

  exec.sendSignal('SIGINT');

  const exit = await exec.exit;

  expect(exit.signal).toBe('SIGINT');
});
