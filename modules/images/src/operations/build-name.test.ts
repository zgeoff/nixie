import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it keeps a name sealed, and null clears it', async () => {
  const ctx = await setupTest();
  const drawn = await ctx.draw({ prompt: 'a cove' });

  await ctx.assistant('images.name', { imageID: drawn.imageID, name: 'cove, final' });
  await ctx.assistant('images.name', { imageID: drawn.imageID, name: null });

  const read = await ctx.assistant('images.read', { imageID: drawn.imageID });
  const log = await ctx.host.readOpenedLog();

  const clears = log
    .filter((event) => event.envelope.kind === 'images.named')
    .map((event) => event.envelope.clear);

  expect(read).toMatchObject({ kind: 'done', value: { name: null } });
  expect(JSON.stringify(clears)).not.toContain('cove');
});

test.each(['images.name', 'images.pin', 'images.unpin'])(
  'it refuses a picture that is unknown or forgotten in %s',
  async (operation) => {
    const ctx = await setupTest();
    const drawn = await ctx.draw({ prompt: 'a cove' });

    await ctx.assistant('images.forget', { imageID: drawn.imageID });

    const input = operation === 'images.name' ? { name: 'x' } : {};

    const unknown = await ctx.assistant(operation, { imageID: 'img_none', ...input });
    const forgotten = await ctx.assistant(operation, { imageID: drawn.imageID, ...input });

    expect([unknown, forgotten]).toMatchObject([
      { kind: 'refused', refusal: { kind: 'no-image' } },
      { kind: 'refused', refusal: { kind: 'forgotten' } },
    ]);
  },
);
