import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'preview-gateway-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const source = join(root, 'app', 'apps', 'model-gateway', 'src');

  await mkdir(join(root, 'data'), { recursive: true });
  await mkdir(source, { recursive: true });

  // a recorder in place of the gateway, which writes the arguments it ran with
  await writeFile(
    join(source, 'main.ts'),
    `await Bun.write(${JSON.stringify(join(root, 'calls.json'))}, JSON.stringify(Bun.argv.slice(2)));\n`,
  );

  const runScript = (): Promise<number> => {
    const child = Bun.spawn([join(import.meta.dir, 'run-model-gateway.sh')], {
      env: { PATH: process.env['PATH'] ?? '', NIXIE_PREVIEW_ROOT: root },
      stdout: 'ignore',
      stderr: 'inherit',
    });

    return child.exited;
  };

  return { root, runScript, tokenPath: join(root, 'data', 'control-token') };
}

test('it runs the gateway on its config, with a control token that only its user reads', async () => {
  const ctx = await setupTest();
  const code = await ctx.runScript();
  const callsText = await readFile(join(ctx.root, 'calls.json'), 'utf8');

  const calls: unknown = JSON.parse(callsText);

  const token = await readFile(ctx.tokenPath, 'utf8');
  const stats = await stat(ctx.tokenPath);

  expect({ code, calls, token, mode: stats.mode & 0o777 }).toStrictEqual({
    code: 0,
    calls: ['--config', `${ctx.root}/app/preview/model-gateway.yaml`],
    token: expect.stringMatching(/^[A-Za-z0-9+/]{43}=\n$/u),
    mode: 0o600,
  });
});

test('it keeps the control token that a start before wrote', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.tokenPath, 'kept-token\n');

  const code = await ctx.runScript();
  const token = await readFile(ctx.tokenPath, 'utf8');

  expect({ code, token }).toStrictEqual({ code: 0, token: 'kept-token\n' });
});
