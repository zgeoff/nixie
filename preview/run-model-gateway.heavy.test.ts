import { expect, test } from 'bun:test';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createStubBin, linkCommands } from '@zgeoff/testing/bin';
import { createTempDir } from '@zgeoff/testing/fs';

async function setupTest() {
  const root = createTempDir('preview-gateway-').path;
  const stubDirectory = join(root, 'bin');

  await mkdir(join(root, 'data'), { recursive: true });

  // a stand-in for Bun, which the script hands the gateway to
  const bun = createStubBin(stubDirectory, 'bun', { answers: [{ args: [] }] });

  linkCommands(stubDirectory, ['head', 'base64']);

  // the folder is the script's whole PATH, so it runs no program the test did not name
  const runScript = async () => {
    const child = Bun.spawn([join(import.meta.dir, 'run-model-gateway.sh')], {
      cwd: root,
      env: { PATH: stubDirectory, HOME: root, TMPDIR: root, NIXIE_PREVIEW_ROOT: root },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);

    return { exitCode, stdout, stderr };
  };

  return { root, bun, runScript, tokenPath: join(root, 'data', 'control-token') };
}

test('it runs the gateway on its config, with a control token that only its user reads', async () => {
  const ctx = await setupTest();
  const result = await ctx.runScript();
  const token = await readFile(ctx.tokenPath, 'utf8');
  const stats = await stat(ctx.tokenPath);

  expect({
    result,
    calls: ctx.bun.readCalls().map((call) => call.argv),
    token,
    mode: stats.mode & 0o777,
  }).toStrictEqual({
    result: { exitCode: 0, stdout: '', stderr: '' },
    calls: [
      [
        '--define',
        'NIXIE_TEST_BUILD=false',
        `${ctx.root}/app/apps/model-gateway/src/main.ts`,
        '--config',
        `${ctx.root}/app/preview/model-gateway.yaml`,
      ],
    ],
    token: expect.stringMatching(/^[A-Za-z0-9+/]{43}=\n$/u),
    mode: 0o600,
  });
});

test('it keeps the control token that a start before wrote', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.tokenPath, 'kept-token\n');

  const result = await ctx.runScript();
  const token = await readFile(ctx.tokenPath, 'utf8');

  expect({ result, token }).toStrictEqual({
    result: { exitCode: 0, stdout: '', stderr: '' },
    token: 'kept-token\n',
  });
});
