import { expect, test } from 'bun:test';
import { parseRuleDraft } from './parse-rule-draft.ts';

test('it parses a draft with a name and a ruling, keeping every field', () => {
  expect(
    parseRuleDraft('{"name":"water the ferns","ruling":"allow","effects":["garden.water"]}'),
  ).toStrictEqual({
    kind: 'parsed',
    body: { name: 'water the ferns', ruling: 'allow', effects: ['garden.water'] },
  });
});

test.each([
  ['text that is not JSON', '{"name":', 'The draft is not valid JSON.'],
  ['a list', '[]', 'The draft needs a name and a ruling of allow, ask or deny.'],
  [
    'a draft with no name',
    '{"ruling":"ask"}',
    'The draft needs a name and a ruling of allow, ask or deny.',
  ],
  [
    'a draft with an unknown ruling',
    '{"name":"prune","ruling":"maybe"}',
    'The draft needs a name and a ruling of allow, ask or deny.',
  ],
])('it refuses %s', (_case, text, message) => {
  expect(parseRuleDraft(text)).toStrictEqual({ kind: 'invalid', message });
});
