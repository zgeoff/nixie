import { expect, test } from 'bun:test';
import { renderToolChange } from './render-tool-change.ts';

test('it names what came and what went', () => {
  expect(renderToolChange(['garden_dig', 'shed_rake'], ['garden_dig', 'bakery_greet'])).toBe(
    'New tools: bakery_greet. Tools you no longer have: shed_rake.',
  );
});

test('it says nothing when the names are the same in another order', () => {
  expect(renderToolChange(['shed_rake', 'garden_dig'], ['garden_dig', 'shed_rake'])).toBeNull();
});
