import { expect, test } from 'bun:test';
import { parseDismissedKeys } from './parse-dismissed-keys.ts';

test.each([
  [
    'the keys that a tab stored',
    '["question-1 ","question-2 90"]',
    ['question-1 ', 'question-2 90'],
  ],
  ['none for a tab that stored nothing', null, []],
  ['none for text that is no JSON', '[', []],
  ['none for another shape', '{"question-1":true}', []],
])('it reads %s', (_name, text, expected) => {
  expect([...parseDismissedKeys(text)]).toStrictEqual(expected);
});
