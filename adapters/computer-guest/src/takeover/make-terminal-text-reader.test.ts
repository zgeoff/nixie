import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { makeTerminalTextReader } from './make-terminal-text-reader.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'terminal-log-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const path = join(folder, 'terminal.log');
  const ownUID = process.getuid?.() ?? 0;

  return { path, ownUID, readText: makeTerminalTextReader(path, ownUID) };
}

test('it reads the visible lines from the end of the log', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, '$ ls\r\nnotes.md\r\n$ ');

  const text = await ctx.readText();

  expect(text).toBe('$ ls\nnotes.md\n$');
});

test('it reads nothing from a log that does not exist', async () => {
  const ctx = await setupTest();
  const text = await ctx.readText();

  expect(text).toBe('');
});

test('it reads only the end of a long log', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, `${'x'.repeat(100_000)}\nlast line\n`);

  const text = await ctx.readText();

  expect(text.length).toBeLessThan(70_000);
  expect(text).toEndWith('x\nlast line');
});

test('it reads nothing from a log that is a link to another file', async () => {
  const ctx = await setupTest();

  const target = `${ctx.path}.target`;

  await writeFile(target, 'held\n');
  await symlink(target, ctx.path);

  const text = await ctx.readText();

  expect(text).toBe('');
});

test('it reads nothing from a log that is a pipe, and does not wait on it', async () => {
  const ctx = await setupTest();

  await $`mkfifo ${ctx.path}`.quiet();

  const text = await ctx.readText();

  expect(text).toBe('');
});

test('it reads nothing from a log that another account owns', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.path, 'held\n');

  const readText = makeTerminalTextReader(ctx.path, ctx.ownUID + 1);

  const text = await readText();

  expect(text).toBe('');
});
