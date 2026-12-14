import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readTestTemplate } from './read-test-template';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'test-template-'));

  const name = `orchard-${crypto.randomUUID()}`;
  const templates: string[] = [];

  onTestFinished(async () => {
    await Promise.all([
      rm(directory, { recursive: true, force: true }),
      ...templates.flatMap((template) => [
        rm(template, { recursive: true, force: true }),
        rm(`${template}.used`, { force: true }),
        rm(`${template}.lock`, { recursive: true, force: true }),
      ]),
    ]);
  });

  await writeFile(join(directory, 'entry.ts'), 'export const pear = 1;\n');

  const write = mock((building: string) => writeFile(join(building, 'out.js'), 'pear'));

  return {
    directory,
    write,
    readDatabase: async (build: (building: string) => Promise<void>) => {
      const template = await readTestTemplate({
        name,
        root: directory,
        inputs: ['*.ts'],
        writeInTempDir: true,
        write: build,
      });

      templates.push(template);

      return template;
    },
    read: async (checkout: string) => {
      const template = await readTestTemplate({
        name,
        checkout,
        root: directory,
        inputs: ['*.ts'],
        write,
      });

      templates.push(template);

      return template;
    },
    readShared: async (root: string) => {
      const template = await readTestTemplate({ name, root, inputs: ['*.ts'], write });

      templates.push(template);

      return template;
    },
    copyEntry: async () => {
      const other = await mkdtemp(join(tmpdir(), 'test-template-'));

      onTestFinished(() => rm(other, { recursive: true, force: true }));

      await writeFile(join(other, 'entry.ts'), 'export const pear = 1;\n');

      return other;
    },
  };
}

test('it copies the completed database from temporary storage and removes the working folder', async () => {
  const ctx = await setupTest();

  let working = '';

  const template = await ctx.readDatabase(async (directory) => {
    working = directory;

    await writeFile(join(directory, 'orchard.db'), 'pear');
  });

  const cached = await ctx.readDatabase(ctx.write);
  const contents = await Bun.file(join(cached, 'orchard.db')).text();

  expect(cached).toBe(template);
  expect(ctx.write).not.toHaveBeenCalled();
  expect(contents).toBe('pear');
  expect(dirname(working)).toBe(tmpdir());

  await expect(stat(working)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('it removes the temporary database when the build fails', async () => {
  const ctx = await setupTest();

  let working = '';

  const failed = ctx.readDatabase(async (directory) => {
    working = directory;

    await writeFile(join(directory, 'orchard.db'), 'partial');

    throw new Error('migration failed');
  });

  await expect(failed).rejects.toThrow('migration failed');

  expect(dirname(working)).toBe(tmpdir());

  await expect(stat(working)).rejects.toMatchObject({ code: 'ENOENT' });

  const retried = await ctx.readDatabase(ctx.write);
  const partial = await Bun.file(join(retried, 'orchard.db')).exists();

  expect(ctx.write).toHaveBeenCalledOnce();
  expect(partial).toBeFalse();
});

test('it builds a template once for a checkout, and hands the same folder to a later caller', async () => {
  const ctx = await setupTest();
  const first = await ctx.read('/srv/orchard');
  const second = await ctx.read('/srv/orchard');
  const output = await Bun.file(join(first, 'out.js')).text();

  expect(second).toBe(first);
  expect(ctx.write).toHaveBeenCalledOnce();
  expect(output).toBe('pear');
});

test('it builds another template for another checkout of the same files', async () => {
  const ctx = await setupTest();
  const orchard = await ctx.read('/srv/orchard');
  const vineyard = await ctx.read('/srv/vineyard');

  expect(vineyard).not.toBe(orchard);
  expect(ctx.write).toHaveBeenCalledTimes(2);
});

test('it hands one template to two checkouts of the same files when the build embeds no path', async () => {
  const ctx = await setupTest();
  const copy = await ctx.copyEntry();
  const first = await ctx.readShared(ctx.directory);
  const second = await ctx.readShared(copy);

  expect(second).toBe(first);
  expect(ctx.write).toHaveBeenCalledOnce();
});
