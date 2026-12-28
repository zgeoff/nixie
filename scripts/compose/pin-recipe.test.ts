import { expect, test } from 'bun:test';
import { join } from 'node:path';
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
