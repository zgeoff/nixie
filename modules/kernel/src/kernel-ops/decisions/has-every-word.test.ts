import { expect, test } from 'bun:test';
import { hasEveryWord } from './has-every-word.ts';

test.each([
  ['a whole word', ['Lent Dune to Sam'], ['dune'], true],
  ['a word the texts lack', ['Lent Dune to Sam'], ['lend'], false],
  ['a part word', ['Lent Dune to Sam'], ['un'], true],
  ['a word in any case', ['LENT DUNE'], ['dune'], true],
  ['a word in a wide letter form', ['Ｄｕｎｅ'], ['dune'], true],
  ['every word across the texts', ['Lent Dune', 'to Sam'], ['dune', 'sam'], true],
  ['one word missing', ['Lent Dune'], ['dune', 'sam'], false],
  ['a word only across the join of two texts', ['Lent Du', 'ne'], ['dune'], false],
  ['no texts', [], ['dune'], false],
])('#hasEveryWord matches %s as %p', (_name, texts, words, expected) => {
  expect(hasEveryWord(texts, words)).toBe(expected);
});
