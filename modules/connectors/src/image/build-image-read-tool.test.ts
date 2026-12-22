import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildStubImageProvider } from '../test-utils/build-stub-image-provider';
import { readImageID, readToolResult } from '../test-utils/read-tool-result';
import { seedCodeRunImage } from '../test-utils/seed-code-run-image';
import { seedImage } from '../test-utils/seed-image';
import { startTestImages } from '../test-utils/start-test-images';

test('it shows a stored image again with the prompt it was drawn from', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const drawn = await ctx.read('image.draw', { prompt: 'a small cove' });
  const reply = await ctx.call('image.read', { image: readImageID(drawn) });

  expect(readToolResult(reply)).toStrictEqual({
    image: readImageID(drawn),
    from: null,
    prompt: 'a small cove',
    size: '100x50',
  });

  expect(reply.content.map((block) => block.type)).toStrictEqual(['text', 'image']);
});

test('it shows only the region of a stored image, enlarged', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const drawn = await ctx.read('image.draw', { prompt: 'a small cove' });

  const reply = await ctx.call('image.read', {
    image: readImageID(drawn),
    region: { left: 0.5, top: 0, width: 0.25, height: 1 },
  });

  const shown = reply.content.find((block) => block.type === 'image');

  invariant(shown?.type === 'image');

  // the drawing is 100 by 50 pixels, so the region is 25 by 50
  await expect(new Bun.Image(Buffer.from(shown.data, 'base64')).metadata()).resolves.toMatchObject({
    width: 784,
    height: 1568,
  });
});

test('it refuses an image that does not exist', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const reply = await ctx.call('image.read', { image: 'nosuchimage' });

  expect(readToolResult(reply)).toMatchObject({ refused: { code: 'UNKNOWN_IMAGE' } });
});

test.each([
  { part: 'the whole picture', region: {} },
  { part: 'a region', region: { region: { left: 0, top: 0, width: 0.5, height: 0.5 } } },
])(
  'it gives the reason when it cannot show $part of an image whose bytes do not decode',
  async (row) => {
    const ctx = await startTestImages({
      providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
    });

    await seedImage(ctx.log, {
      image: 'q7w2e9r4ty',
      source: 'draw',
      prompt: 'a small cove',
      bytes: new Uint8Array(Buffer.from('no picture')),
    });

    const reply = await ctx.call('image.read', { image: 'q7w2e9r4ty', ...row.region });

    expect(readToolResult(reply)).toMatchObject({ refused: { code: 'IMAGE_UNREADABLE' } });
  },
);

test('it shows a drawn image whose bytes hold a card code', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },

    // every PNG holds IDAT, so it stands for digits that compressed bytes hold by chance
    guardedValues: [{ value: 'IDAT', kind: 'card_code', marker: '[code removed]' }],
  });

  const drawn = await ctx.read('image.draw', { prompt: 'a small cove' });
  const reply = await ctx.call('image.read', { image: readImageID(drawn) });

  expect(reply.content.map((block) => block.type)).toStrictEqual(['text', 'image']);
});

test('it shows an imported image whose bytes hold a card code', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
    guardedValues: [{ value: 'IDAT', kind: 'card_code', marker: '[code removed]' }],
  });

  const seeded = await seedCodeRunImage(ctx.log, {
    thread: 'conversation',
    width: 64,
    height: 48,
    format: 'png',
  });

  const imported = await ctx.read('image.import', { file: seeded.file });
  const reply = await ctx.call('image.read', { image: readImageID(imported) });

  expect(reply.content.map((block) => block.type)).toStrictEqual(['text', 'image']);
});
