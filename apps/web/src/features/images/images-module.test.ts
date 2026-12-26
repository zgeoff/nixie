import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { imagesModule } from './images-module.tsx';

test.each([
  ['images.drawn', ['images.list', 'images.read', 'images.read-settings']],
  ['events.erased', ['images.list', 'images.read']],
])('it reads the page again after %s', (kind, operations) => {
  expect<readonly string[]>(
    collectWatchedOperations(imagesModule.watches ?? [], kind),
  ).toStrictEqual(operations);
});

test.each([
  ['Pond', 'the image “Pond”'],
  [null, 'the image “a heron”'],
])('it names an image called %p %s', async (name, words) => {
  const stub = buildStubNixie({
    'images.read': {
      imageID: 'pond',
      shortID: 'img_4d2s',
      fromImageID: null,
      origin: 'drawn',
      size: '8x8',
      name,
      prompt: 'a heron',
      isPinned: false,
      madeAtMs: 0,
      picture: { fileID: 'file-pond' },
    },
  });

  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);

  const named = await imagesModule.subjects?.name({ type: 'images.image', id: 'pond' }, read);

  expect(named).toBe(words);
});

test('it gives a forgotten image no name', async () => {
  const stub = buildStubNixie(
    {},
    {
      'images.read': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'forgotten', imageID: 'pond', fromImageID: null },
        sentence: 'The picture was forgotten.',
      },
    },
  );

  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);

  const named = await imagesModule.subjects?.name({ type: 'images.image', id: 'pond' }, read);

  expect(named).toBeNull();
});

test('it fails to name an image that nixie has none of', async () => {
  const stub = buildStubNixie(
    {},
    {
      'images.read': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'no-image', imageID: 'pond' },
        sentence: 'No picture in the library has that ID.',
      },
    },
  );

  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);
  const naming = imagesModule.subjects?.name({ type: 'images.image', id: 'pond' }, read);

  await expect(naming).rejects.toThrow();
});
