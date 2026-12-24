import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it reads a long text in parts', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.files.set('log.txt', new TextEncoder().encode(`${'a'.repeat(20_000)}tide`));

  const read = await ctx.assistant.act('computer.read-file', { path: 'log.txt', part: 2 });

  expect(read).toMatchObject({
    kind: 'done',
    value: { path: 'log.txt', text: 'tide', part: 2, parts: 2 },
  });
});

test('it shows a picture', async () => {
  const ctx = await startComputerHost();
  const picture = await encodeTestPicture({ width: 20, height: 10 }, 'png');

  ctx.desktop.files.set('charts/tide.png', picture);

  const read = await ctx.assistant.act('computer.read-file', { path: 'charts/tide.png' });

  expect(read).toMatchObject({
    kind: 'done',
    value: { path: 'charts/tide.png', picture: expect.any(String) },
  });
});

test('it refuses a file that is neither text nor a picture', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.files.set('a.bin', new Uint8Array([0, 1, 2]));

  const read = await ctx.assistant.act('computer.read-file', { path: 'a.bin' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'not-text' } });
});

test('it says that there is no such file', async () => {
  const ctx = await startComputerHost();
  const read = await ctx.assistant.act('computer.read-file', { path: 'gone.txt' });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'missing', message: 'There is no such file.' },
  });
});
