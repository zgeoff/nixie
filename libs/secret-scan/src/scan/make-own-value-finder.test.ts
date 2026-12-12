import { expect, test } from 'bun:test';
import { buildKey } from '../test-utils/build-key';
import { makeOwnValueFinder } from './make-own-value-finder';

test('it reports the own-value rule for a text that holds an own value percent-encoded', () => {
  const find = makeOwnValueFinder(() => ['p@ss w/rd&+='], 8);

  expect(find('cookie: session=p%40ss%20w%2Frd%26%2B%3D')).toStrictEqual({ rule: 'nixie-secret' });
});

test('it reports nothing for a public key, because it runs no public rule', () => {
  const find = makeOwnValueFinder(() => [buildKey('alphanumeric', 20, 9)], 8);

  expect(find(`cookie: id=ghp_${buildKey('alphanumeric', 36)}`)).toStrictEqual(null);
});
