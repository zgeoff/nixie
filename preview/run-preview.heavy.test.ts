import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'preview-entry-'));

  onTestFinished(() => rm(root, { recursive: true, force: true }));

  const app = join(root, 'app');

  await mkdir(join(root, 'var', 'lib', 'nixie-preview'), { recursive: true });
  await mkdir(join(app, 'apps', 'server', 'src'), { recursive: true });

  // a recorder in place of nixie, which writes the arguments it ran with
  await writeFile(
    join(app, 'apps', 'server', 'src', 'main.ts'),
    `await Bun.write(${JSON.stringify(join(root, 'calls.json'))}, JSON.stringify(Bun.argv.slice(2)));\n`,
  );

  const script = join(import.meta.dir, 'run-preview.sh');

  return { root, script };
}

test("it runs nixie on the preview's config, with the test manifest and the plain sops", async () => {
  const ctx = await setupTest();

  const child = Bun.spawn(['sh', ctx.script, 'serve'], {
    env: {
      PATH: process.env['PATH'] ?? '',
      NIXIE_PREVIEW_ROOT: ctx.root,
    },
    stdout: 'ignore',
    stderr: 'inherit',
  });

  const code = await child.exited;
  const callsText = await readFile(join(ctx.root, 'calls.json'), 'utf8');

  const calls: unknown = JSON.parse(callsText);

  expect(code).toBe(0);

  expect(calls).toStrictEqual([
    'serve',
    '--config',
    `${ctx.root}/app/preview/config.yaml`,
    '--manifest',
    `${ctx.root}/app/preview/sandbox-manifest.json`,
    '--sops',
    `${ctx.root}/app/preview/run-plain-sops.sh`,
    '--encoder',
    `${ctx.root}/app/node_modules/.cache/nixie-encoder`,
  ]);
});
