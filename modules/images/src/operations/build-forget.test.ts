import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { rulePhotosAsk } from '../test-utils/rule-photos-ask.ts';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it takes the picture and its name, and leaves an edit of it with its place in the chain', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });
  const edit = await ctx.draw({ prompt: 'warmer', fromImageID: first.imageID });

  await ctx.assistant('images.name', { imageID: first.imageID, name: 'windmill lagoon' });

  const kept = ctx.outside.held.size;

  const traces = await forgetAndReadTraces(ctx.host, {
    words: 'windmill lagoon',
    forget: () => ctx.you('images.forget', { imageID: first.imageID }),
  });

  await ctx.host.runWorker('files.clean-up');

  const read = await ctx.assistant('images.read', { imageID: edit.imageID });

  // the request that gave the name keeps its own words
  expect(traces.after).not.toContain('log: images.named');
  expect(ctx.outside.held.size).toBe(kept - 1);
  expect(read).toMatchObject({ kind: 'done', value: { fromImageID: first.imageID } });
});

test('it lets the assistant forget what it drew, and only you what came from a file', async () => {
  const ctx = await setupTest();
  const drawn = await ctx.draw({ prompt: 'a cove' });
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);
  const own = await ctx.assistant('images.forget', { imageID: drawn.imageID });
  const refused = await ctx.assistant('images.forget', { imageID: imported.imageID });
  const yours = await ctx.you('images.forget', { imageID: imported.imageID });
  const again = await ctx.you('images.forget', { imageID: imported.imageID });

  expect([own, refused, yours, again]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'imported' } },
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'forgotten' } },
  ]);
});

test('it withdraws a card that shows the picture', async () => {
  const ctx = await startImagesHost({ policy: rulePhotosAsk });
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);

  await ctx.assistant('images.draw', { prompt: 'a cartoon', fromImageID: imported.imageID });

  const before = await ctx.readCards();

  await ctx.you('images.forget', { imageID: imported.imageID });

  const after = await ctx.readCards();

  expect([before.length, after.length]).toStrictEqual([1, 0]);
});
