import { expect, test } from 'bun:test';
import { collectImagesPlan } from './collect-images-plan.ts';
import type { StagedImage, V1Image } from './types.ts';

function setupTest() {
  const staged: StagedImage = {
    kind: 'present',
    content: new Uint8Array([1]),
    prompt: null,
    references: null,
    sourceFileID: null,
  };

  return {
    collect: (image: Partial<V1Image>) =>
      collectImagesPlan({
        source: {
          images: [
            {
              imageID: 'fence00001',
              uuid: 'uuid-fence',
              sequence: 7,
              position: 0,
              parentID: null,
              source: 'draw',
              sourceSequence: null,
              isPinned: false,
              profile: null,
              model: null,
              size: '8x6',
              createdAtMs: 7000,
              ...image,
            },
          ],
          calls: new Map([[7, 6]]),
          names: [],
          pins: [],
          quotingCalls: [],
        },
        staged: new Map([['fence00001', staged]]),
        names: new Map(),
        quotes: new Map(),
        assistantID: 'assistant',
        eventIDOf: (sequence) => `event-${String(sequence)}`,
        newID: () => 'new-file',
        newFileShortID: () => 'fle_1',
      }).pictures,
  };
}

test('it ties the image of a photo to the message that brought it', () => {
  const ctx = setupTest();
  const [picture] = ctx.collect({ source: 'photo', sourceSequence: 3 });

  expect(picture).toMatchObject({
    origin: {
      kind: 'imported',
      hasPhoto: true,
      copies: [{ type: 'threads.message', id: 'event-3' }],
    },
  });
});

test('it says unknown where v1 kept no profile and no model', () => {
  const ctx = setupTest();
  const [picture] = ctx.collect({});

  expect(picture?.origin).toStrictEqual({
    kind: 'drawn',
    prompt: null,
    fromImageID: null,
    referenceImageIDs: [],
    profile: 'unknown',
    model: 'unknown',
  });
});

test('it takes the time of the newest pin, or the time the image was made', () => {
  const ctx = setupTest();
  const [pinned] = ctx.collect({ isPinned: true });
  const [unpinned] = ctx.collect({});

  expect([pinned?.pinnedAtMs, unpinned?.pinnedAtMs]).toStrictEqual([7000, null]);
});
