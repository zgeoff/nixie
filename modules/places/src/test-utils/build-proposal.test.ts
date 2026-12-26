import { expect, test } from 'bun:test';
import { buildProposal } from './build-proposal.ts';

test('it builds one place to know and one to block', () => {
  expect(buildProposal().places.map((place) => [place.place, place.level])).toStrictEqual([
    ['shop.example', 'known'],
    ['ads.example', 'blocked'],
  ]);
});
