import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { makeFunctionPicker } from './make-function-picker.ts';

function setupTest() {
  const worded: string[] = [];

  return {
    worded,
    pick: makeFunctionPicker({
      listHiddenOperations: () => ['garden.recall'],
      wordListings: (listings) => {
        worded.push(...listings.map((listing) => listing.operation));

        return listings.map((listing) => ({ ...listing, toolName: 'beds_water' }));
      },
    }),
    listing: (operation: string): Listing => ({
      operation,
      group: { name: 'garden', about: null },
      toolName: operation,
      description: `Does ${operation}.`,
      isFromOutside: false,
      input: { type: 'object' },
      output: { type: 'null' },
      refusal: null,
      effects: [],
      content: null,
      pins: {},
      keepsResult: true,
    }),
  };
}

test('it names what a script may call by the words of its tool, and words nothing that a script may not call', () => {
  const ctx = setupTest();

  const picked = ctx.pick([
    ctx.listing('garden.recall'),
    ctx.listing('scripts.run'),
    ctx.listing('garden.water'),
  ]);

  expect({ functions: [...picked.functions.keys()], worded: ctx.worded }).toStrictEqual({
    functions: ['beds.water'],
    worded: ['garden.water'],
  });
});
