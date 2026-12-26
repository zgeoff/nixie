import { expect, test } from 'bun:test';
import { parseAnsweredOffers } from './parse-answered-offers.ts';

test.each([
  ['nothing stored', null, []],
  ['a list of IDs', '["moment-1","moment-2"]', ['moment-1', 'moment-2']],
  ['a list with something else in it', '["moment-1",7]', ['moment-1']],
  ['JSON of another shape', '{"moment-1":true}', []],
  ['broken text', '["moment-1', []],
])('it reads %s', (_case, text, expected) => {
  expect(parseAnsweredOffers(text)).toStrictEqual(expected);
});
