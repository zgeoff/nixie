import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from '../functions/pick-functions.ts';
import { buildExecuteDescription } from '../operations/build-execute-description.ts';
import { wordRunListing } from './word-run-listing.ts';

function setupTest() {
  const base: Listing = {
    operation: 'scripts.run',
    group: { name: 'scripts', about: null },
    toolName: 'execute',
    description: buildExecuteDescription({ abilities: [], example: null }),
    isFromOutside: false,
    input: { type: 'object' },
    output: { type: 'null' },
    refusal: null,
    effects: [],
    content: null,
    pins: {},
    keepsResult: true,
  };

  const water = { ...base, operation: 'garden.water', toolName: 'garden_water' };

  return {
    run: base,
    water,
    word: (run: Listing, listing: Listing) =>
      wordRunListing(
        {
          abilities: { 'garden.water': 'water the beds' },
          example: { operation: 'garden.water', code: 'return nixie.garden.water({});' },
        },
        run,
        pickFunctions([listing]),
      ).description,
  };
}

test('it says what the scripts of the thread can do, with the example', () => {
  const ctx = setupTest();

  expect(ctx.word(ctx.run, ctx.water)).toBe(
    buildExecuteDescription({
      abilities: ['water the beds'],
      example: 'return nixie.garden.water({});',
    }),
  );
});

test('it says nothing of what a connected server brings', () => {
  const ctx = setupTest();

  expect(ctx.word(ctx.run, { ...ctx.water, isFromOutside: true })).toBe(ctx.run.description);
});

test('it keeps the words that a distribution gives execute itself', () => {
  const ctx = setupTest();

  expect(ctx.word({ ...ctx.run, description: 'Runs a script.' }, ctx.water)).toBe('Runs a script.');
});
