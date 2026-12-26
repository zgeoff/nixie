import { expect, test } from 'bun:test';
import { buildPlaceReplies } from './build-place-replies.ts';

test('it queues each call on the list of places that the script asks for', () => {
  const replies = buildPlaceReplies({
    placeProposal: [{ place: 'shop.example', level: 'known', why: 'You order here.' }],
    contactProposal: { place: 'sam@example.org', name: 'Sam' },
    blockPlace: 'ads.example',
    removePlace: 'place-1',
  });

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'places_propose',
        input: { places: [{ place: 'shop.example', level: 'known', why: 'You order here.' }] },
      },
    },
    {
      toolUse: { name: 'places_propose_contact', input: { place: 'sam@example.org', name: 'Sam' } },
    },
    { toolUse: { name: 'places_block', input: { place: 'ads.example' } } },
    { toolUse: { name: 'places_remove', input: { placeID: 'place-1' } } },
  ]);
});

test('it queues nothing for a script that leaves the list alone', () => {
  expect(buildPlaceReplies({})).toStrictEqual([]);
});
