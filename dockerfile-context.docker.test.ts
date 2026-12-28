import { expect, onTestFinished, test } from 'bun:test';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'image-context-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const input = join(folder, 'input');
  const output = join(folder, 'output');

  await Bun.write(join(input, 'Dockerfile'), 'FROM scratch\nWORKDIR /context\nCOPY . .\n');

  return { input, output };
}

test.each([
  {
    image: 'apps/backup-job',
    files: [
      'adapters/computer-guest/src/main.ts',
      'adapters/draw-chromium/src/main.ts',
      'apps/backup-job/src/main.ts',
      'apps/nixie/src/main.ts',
      'bun.lock',
      'modules/book/package.json',
    ],
  },
  {
    image: 'apps/nixie',
    files: [
      'adapters/computer-guest/src/main.ts',
      'adapters/draw-chromium/src/main.ts',
      'apps/backup-job/src/main.ts',
      'apps/nixie/src/main.ts',
      'bun.lock',
      'modules/book/package.json',
    ],
  },
  { image: 'guests/code', files: [] },
  {
    image: 'guests/computer',
    files: ['adapters/computer-guest/src/main.ts', 'bun.lock', 'modules/book/package.json'],
  },
  {
    image: 'guests/draw',
    files: ['adapters/draw-chromium/src/main.ts', 'bun.lock', 'modules/book/package.json'],
  },
  {
    image: 'preview',
    files: [
      'adapters/computer-guest/src/main.ts',
      'adapters/draw-chromium/src/main.ts',
      'apps/backup-job/src/main.ts',
      'apps/nixie/src/main.ts',
      'bun.lock',
      'modules/book/package.json',
      'preview/run-preview.ts',
    ],
  },
])('it copies only the inputs for $image', async (scenario) => {
  const ctx = await setupTest();

  await copyFile(
    join(import.meta.dir, scenario.image, 'Dockerfile.dockerignore'),
    join(ctx.input, 'Dockerfile.dockerignore'),
  );

  for (const path of [
    'adapters/computer-guest/src/main.ts',
    'adapters/draw-chromium/src/main.ts',
    'apps/backup-job/src/main.ts',
    'apps/nixie/src/main.ts',
    'apps/nixie/src/test-utils/fixtures/imported/example.db.gz',
    'apps/nixie/src/test-utils/fixtures/imported/files/example',
    'bun.lock',
    'modules/book/package.json',
    'modules/book/.env.local',
    'preview/run-preview.ts',
    'scratch/notes.txt',
  ]) {
    await Bun.write(join(ctx.input, path), 'sample');
  }

  await $`docker build --output type=local,dest=${ctx.output} ${ctx.input}`.quiet();

  const copied = new Bun.Glob('**/*').scanSync({ cwd: join(ctx.output, 'context'), dot: true });

  expect<readonly string[]>([...copied].toSorted()).toStrictEqual(scenario.files);
});
