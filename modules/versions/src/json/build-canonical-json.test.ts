import { expect, test } from 'bun:test';
import { buildCanonicalJSON } from './build-canonical-json.ts';

test('it writes the same text for two objects whose keys come in another order', () => {
  const first = buildCanonicalJSON({ beta: [1, { delta: 'x', gamma: null }], alpha: true });
  const second = buildCanonicalJSON({ alpha: true, beta: [1, { gamma: null, delta: 'x' }] });

  expect(first).toBe(second);
});

test('it writes different text for arrays in another order', () => {
  expect(buildCanonicalJSON(['one', 'two'])).not.toBe(buildCanonicalJSON(['two', 'one']));
});

test('it writes nested values as JSON with sorted keys', () => {
  expect(buildCanonicalJSON({ beta: 'two', alpha: [1, null, { gamma: false }] })).toBe(
    '{"alpha":[1,null,{"gamma":false}],"beta":"two"}',
  );
});
