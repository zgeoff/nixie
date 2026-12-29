import { expect, test } from 'bun:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import { pinRecipe } from './pin-recipe.ts';

function setupTest() {
  return {
    nixie: `garden.example.test/nixie:1.2.3@sha256:${'a'.repeat(64)}`,
  };
}

test("it names the release's image in every service of the recipe", async () => {
  const ctx = setupTest();

  const text = await Bun.file(
    join(import.meta.dir, '..', '..', 'deploy', 'compose', 'compose.yaml'),
  ).text();

  const recipe: unknown = Bun.YAML.parse(pinRecipe(text, ctx));

  expect(recipe).toMatchObject({
    services: {
      setup: { image: ctx.nixie },
      nixie: { image: ctx.nixie },
    },
  });
});

test('it makes the folder for manual backups on the data volume', async () => {
  const ctx = setupTest();

  const text = await Bun.file(
    join(import.meta.dir, '..', '..', 'deploy', 'compose', 'compose.yaml'),
  ).text();

  const recipe: unknown = Bun.YAML.parse(pinRecipe(text, ctx));

  expect(recipe).toMatchObject({
    services: {
      setup: { entrypoint: ['sh', '-euc', expect.stringContaining('make_folder /data/backup\n')] },
      nixie: { volumes: expect.arrayContaining(['data:/data']) },
    },
  });
});

test('it gives SQLite a folder on the data volume for large journals', async () => {
  const ctx = setupTest();

  const text = await Bun.file(
    join(import.meta.dir, '..', '..', 'deploy', 'compose', 'compose.yaml'),
  ).text();

  const recipe: unknown = Bun.YAML.parse(pinRecipe(text, ctx));

  expect(recipe).toMatchObject({
    services: {
      setup: { entrypoint: ['sh', '-euc', expect.stringContaining('make_folder /data/tmp\n')] },
      nixie: {
        environment: { SQLITE_TMPDIR: '/data/tmp' },
        volumes: expect.arrayContaining(['data:/data']),
        read_only: true,
      },
    },
  });
});

test('it retries setup when a read-only staged secret remains from an interrupted copy', async () => {
  const folder = createTempDir('nixie-compose-retry').path;

  const text = await Bun.file(
    join(import.meta.dir, '..', '..', 'deploy', 'compose', 'compose.yaml'),
  ).text();

  const recipe: unknown = Bun.YAML.parse(text);
  const services = isRecord(recipe) ? recipe['services'] : undefined;
  const setup = isRecord(services) ? services['setup'] : undefined;
  const entrypoint = isRecord(setup) ? setup['entrypoint'] : undefined;
  const args: readonly unknown[] = Array.isArray(entrypoint) ? entrypoint : [];
  const [shell, flags, script] = args;

  assert.ok(shell === 'sh' && flags === '-euc' && typeof script === 'string');

  mkdirSync(join(folder, 'data'));
  mkdirSync(join(folder, 'host'));
  mkdirSync(join(folder, 'secrets'));

  const secretPath = join(folder, 'secrets', 'orchard');
  const stagedPath = join(folder, 'secrets', '.orchard');

  writeFileSync(join(folder, 'host', 'orchard'), 'replacement');
  writeFileSync(secretPath, 'previous', { mode: 0o400 });
  writeFileSync(stagedPath, 'interrupted', { mode: 0o400 });

  const setupScript = script
    .replaceAll('$$', '$')
    .replaceAll(/\/(?<mount>data|host|secrets)\b/gu, '$<mount>');

  // The test runner can have privileges the setup container drops.
  const commandStubs = `
    chown() { :; }
    cp() {
      if [ -f "$2" ] && [ "$(stat -c %a "$2")" = 400 ]; then
        return 1
      fi
      command cp "$@"
    }
  `;

  const result = Bun.spawnSync([shell, flags, commandStubs + setupScript], {
    cwd: folder,
    env: { PATH: '/usr/bin:/bin' },
  });

  expect({
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    secret: readFileSync(secretPath, 'utf8'),
    mode: statSync(secretPath).mode & 0o777,
    isStaged: existsSync(stagedPath),
  }).toStrictEqual({
    exitCode: 0,
    stdout: '',
    stderr: '',
    secret: 'replacement',
    mode: 0o400,
    isStaged: false,
  });
});

test.each([
  ['a third image', 'busybox:1.37'],
  ['an image that another release pinned', `ghcr.io/zgeoff/nixie:1.2.2@sha256:${'c'.repeat(64)}`],
])('it refuses a recipe that names %s', (_name, image) => {
  expect(() => pinRecipe(`services:\n  setup:\n    image: ${image}\n`, setupTest())).toThrow();
});

test.each([
  ['no digest', 'garden.example.test/nixie:1.2.3'],
  ['the digest that stands for none', `garden.example.test/nixie:1.2.3@sha256:${'0'.repeat(64)}`],
])('it refuses an image with %s', (_name, ref) => {
  expect(() => pinRecipe('services: {}\n', { ...setupTest(), nixie: ref })).toThrow();
});
