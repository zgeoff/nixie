import { expect, mock, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
      ]),
    ]);
  });

  await writeFile(join(directory, 'entry.ts'), 'export const pear = 1;\n');

  const write = mock((building: string) => writeFile(join(building, 'out.js'), 'pear'));

  return {
    directory,
    write,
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
