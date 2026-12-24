import { expect, test } from 'bun:test';
import { buildMockListedMandate } from './build-mock-listed-mandate.ts';

test('it builds a mandate in force', () => {
  expect(buildMockListedMandate()).toMatchObject({ mandate: 'man_4k2', state: 'active' });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockListedMandate({ state: 'expired' })).toMatchObject({
    mandate: 'man_4k2',
    state: 'expired',
  });
});
