import { expect, test } from 'bun:test';
import { isOutsideSources } from './is-outside-sources';

test.each([
  ['every field untrusted', { title: 'untrusted', body: 'untrusted' }, true],
  ['one field trusted', { title: 'untrusted', count: 'owner_data' }, false],
  ['no sources', {}, false],
] as const)('it decides a result with %s is outside: %p', (_title, sources, expected) => {
  expect(isOutsideSources(sources)).toBe(expected);
});
