import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { makeListingWords } from './make-listing-words.ts';

function setupTest() {
  const base = {
    group: { name: 'garden', about: null },
    isFromOutside: false,
    input: { type: 'object', properties: { bed: { type: 'string' } } },
    output: { type: 'null' },
    refusal: null,
    effects: [],
    content: null,
    pins: {},
    keepsResult: true,
  };

  const buildListing = (operation: string): Listing => ({
    ...base,
    operation,
    toolName: operation.replace('.', '_'),
    description: `Does ${operation}.`,
  });

  return {
    buildListing,
    word: makeListingWords(
      { findOperation: buildListing },
      {
        toolWording: {
          'garden.water': {
            name: 'beds_water',
            description: 'Waters a bed.',
            fields: { bed: 'The bed to water.' },
            alongside: {
              'garden.dig': 'To dig it, use garden_dig.',
              'garden.rake': 'To rake it, use garden_rake.',
            },
          },
        },
      },
    ),
  };
}

test('it words each listing, and names another tool only while its operation is in the list', () => {
  const ctx = setupTest();
  const water = ctx.buildListing('garden.water');
  const dig = ctx.buildListing('garden.dig');

  expect(ctx.word([water, dig])).toStrictEqual([
    {
      ...water,
      toolName: 'beds_water',
      description: 'Waters a bed. To dig it, use garden_dig.',
      input: {
        type: 'object',
        properties: { bed: { type: 'string', description: 'The bed to water.' } },
      },
    },
    dig,
  ]);
});

test('it leaves out an operation whose tool name belongs to another', () => {
  const ctx = setupTest();
  const dig = ctx.buildListing('garden.dig');

  expect(ctx.word([ctx.buildListing('beds.water'), dig])).toStrictEqual([dig]);
});
