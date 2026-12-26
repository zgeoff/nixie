import { expect, test } from 'bun:test';
import { collectSameMarkCurrencies } from './collect-same-mark-currencies.ts';

test('it lists every currency whose symbol is a bare dollar for one of them', () => {
  expect(collectSameMarkCurrencies('CAD')).toIncludeAllMembers(['USD', 'CAD', 'AUD', 'CLP']);
});

test('it lists a currency with its own symbol alone', () => {
  expect(collectSameMarkCurrencies('EUR')).toStrictEqual(['EUR']);
});
