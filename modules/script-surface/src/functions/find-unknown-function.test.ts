import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { findUnknownFunction } from './find-unknown-function.ts';
import { pickFunctions } from './pick-functions.ts';

function setupTest() {
  return {
    listing: (operation: string): Listing => ({
      operation,
      group: { name: 'garden', about: null },
      toolName: operation,
      description: `Does ${operation}.`,
      isFromOutside: false,
      input: { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] },
      output: { type: 'null' },
      refusal: null,
      effects: [],
      content: null,
      pins: {},
      keepsResult: true,
    }),
  };
}

test("it finds nothing wrong with a function that nixie has, or with a script's own two", () => {
  const ctx = setupTest();
  const picked = pickFunctions([ctx.listing('garden.water')], []);

  const used = [
    { area: 'garden', name: 'water', line: 1 },
    { area: 'scripts', name: 'help', line: 2 },
    { area: 'scripts', name: 'show', line: 3 },
  ];

  expect(findUnknownFunction(used, picked)).toBeNull();
});

test('it names the line of a function that nixie lacks, and the closest that it has', () => {
  const ctx = setupTest();
  const picked = pickFunctions([ctx.listing('garden.water')], []);

  expect(findUnknownFunction([{ area: 'garden', name: 'watr', line: 4 }], picked)).toBe(
    "uses nixie.garden.watr on line 4, which nixie doesn't have. The closest is nixie.garden.water",
  );
});

test('it names both operations of a function that would stand for two', () => {
  const ctx = setupTest();

  const picked = pickFunctions(
    [ctx.listing('garden.open-door'), ctx.listing('garden.openDoor')],
    [],
  );

  expect(findUnknownFunction([{ area: 'garden', name: 'openDoor', line: 2 }], picked)).toBe(
    'uses nixie.garden.openDoor on line 2, which stands for garden.open-door and garden.openDoor, so a script has neither. Use their own tools',
  );
});
