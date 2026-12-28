import { expect, test } from 'bun:test';
import { parseShippedCommit } from './parse-shipped-commit.ts';

test('it returns the commit that release.json names', () => {
  const text = JSON.stringify({ format: 1, tag: 'v1.2.2', commit: 'a'.repeat(40) });

  expect(parseShippedCommit(text, 'v1.2.2')).toBe('a'.repeat(40));
});

test.each([
  ['cut short', '{"tag":"v1.2.2"', /./u],
  ['that is no object', '[]', /names the release undefined/u],
  ['of another release', `{"tag":"v1.2.1","commit":"${'a'.repeat(40)}"}`, /the release v1\.2\.1/u],
  ['with no commit', '{"tag":"v1.2.2"}', /no full commit ID/u],
  ['with a short commit ID', '{"tag":"v1.2.2","commit":"a1b2c3"}', /no full commit ID/u],
  ['with an option as its commit', '{"tag":"v1.2.2","commit":"--all"}', /no full commit ID/u],
])('it refuses a release.json %s', (_name, text, message) => {
  expect(() => parseShippedCommit(text, 'v1.2.2')).toThrow(message);
});
