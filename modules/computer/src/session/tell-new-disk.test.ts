import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it says that the disk is new in the first result only', async () => {
  const ctx = await startComputerHost();
  const first = await ctx.assistant.act('computer.run', { command: 'ls' });
  const second = await ctx.assistant.act('computer.run', { command: 'ls' });

  expect(first).toMatchObject({ kind: 'done', value: { isNewDisk: true } });
  expect(second).toMatchObject({ kind: 'done', value: { exitCode: 0 } });
  expect(second).not.toHaveProperty('value.isNewDisk');
});

test('it still says so when the live view was the first to open the computer', async () => {
  const ctx = await startComputerHost();

  await ctx.openPage();

  const ran = await ctx.assistant.act('computer.run', { command: 'ls' });

  expect(ran).toMatchObject({ kind: 'done', value: { isNewDisk: true } });
});

test('it still says so after an act that was refused', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.read-file', { path: 'missing.md' });

  const written = await ctx.assistant.act('computer.write-file', { path: 'a.md', text: 'tide' });

  expect(written).toMatchObject({ kind: 'done', value: { isNewDisk: true } });
});

test('it still says so after an export, whose result says nothing of the disk', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.files.set('notes.md', new TextEncoder().encode('high at six'));

  await ctx.assistant.act('computer.export-file', { path: 'notes.md' });

  const read = await ctx.assistant.act('computer.read-file', { path: 'notes.md' });

  expect(read).toMatchObject({ kind: 'done', value: { isNewDisk: true } });
});

test('it says so on a page', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.web.set('https://tide.example/', {});

  await ctx.openPage();

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  expect(opened).toMatchObject({ kind: 'done', value: { isNewDisk: true } });
});
