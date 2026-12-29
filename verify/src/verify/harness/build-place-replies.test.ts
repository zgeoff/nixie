import { expect, test } from 'bun:test';
import { buildPlaceReplies } from './build-place-replies.ts';

test('it queues each call on the list of places that the script asks for', () => {
  const replies = buildPlaceReplies({
    markPlaces: [{ place: 'shop.example', why: 'You order here.' }],
    blockPlace: 'ads.example',
    removePlace: 'place-1',
  });

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'places_mark',
        input: { places: [{ place: 'shop.example', why: 'You order here.' }] },
      },
    },
    { toolUse: { name: 'places_block', input: { place: 'ads.example' } } },
    { toolUse: { name: 'places_remove', input: { placeID: 'place-1' } } },
  ]);
});

test('it queues nothing for a script that leaves the list alone', () => {
  expect(buildPlaceReplies({})).toStrictEqual([]);
});
