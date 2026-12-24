import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from '../functions/pick-functions.ts';
import { renderHelp } from './render-help.ts';

function setupTest() {
  return {
    words: { buildSchema: () => ({ type: 'object' }) },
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

test('it names the areas for one that nixie lacks', () => {
  const ctx = setupTest();
  const picked = pickFunctions([ctx.listing('garden.water'), ctx.listing('attic.dust')], []);

  expect(renderHelp(picked, 'shed', ctx.words)).toBe(
    'nixie has no area named shed. The areas are attic, garden. nixie.scripts.help({ area }) gives the functions of one.',
  );
});

test('it names both operations of an area in which every function stands for two', () => {
  const ctx = setupTest();

  const picked = pickFunctions(
    [ctx.listing('garden.open-door'), ctx.listing('garden.openDoor')],
    [],
  );

  expect(renderHelp(picked, 'garden', ctx.words)).toBe(
    '// nixie.garden.openDoor would stand for garden.open-door and garden.openDoor, so a script has neither.',
  );
});
