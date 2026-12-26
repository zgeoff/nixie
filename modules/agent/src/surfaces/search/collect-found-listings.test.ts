import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { collectFoundListings } from './collect-found-listings.ts';

function setupTest() {
  return {
    rake: {
      operation: 'shed.rake',
      group: { name: 'shed', about: null },
      toolName: 'shed_rake',
      description: 'Levels the soil.',
      isFromOutside: false,
      input: { type: 'object', properties: {} },
      output: { type: 'null' },
      refusal: null,
      effects: [],
      content: null,
      pins: {},
      keepsResult: true,
    } satisfies Listing,
  };
}

test('it finds an operation by a word within the first 500 characters', () => {
  const ctx = setupTest();

  expect(collectFoundListings([ctx.rake], { query: `${'-'.repeat(496)}rake` })).toStrictEqual([
    ctx.rake,
  ]);
});

test('it reads no word past the first 500 characters', () => {
  const ctx = setupTest();

  expect(collectFoundListings([ctx.rake], { query: `${'-'.repeat(500)}rake` })).toStrictEqual([]);
});
