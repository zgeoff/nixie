import { expect, test } from 'bun:test';
import { parseRuleSentence } from './parse-rule-sentence.ts';

test.each([
  ['plain words', 'Allow it.', [{ kind: 'text', text: 'Allow it.' }]],
  [
    'the ruling and a value',
    '**Allow** `garden.water` now',
    [
      { kind: 'strong', text: 'Allow' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'garden.water' },
      { kind: 'text', text: ' now' },
    ],
  ],
  ['a value that holds a mark', '`**`', [{ kind: 'code', text: '**' }]],
  ['a value that holds a backtick', '`` a`b ``', [{ kind: 'code', text: 'a`b' }]],
  [
    'a mark that nothing closes',
    'the `bed and **path',
    [{ kind: 'text', text: 'the `bed and **path' }],
  ],
  ['no words', '', []],
] as const)('it reads %s', (_title, sentence, expected) => {
  expect(parseRuleSentence(sentence)).toStrictEqual([...expected]);
});
