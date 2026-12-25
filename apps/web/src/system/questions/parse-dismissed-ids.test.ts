import { expect, test } from 'bun:test';
import { parseDismissedIDs } from './parse-dismissed-ids.ts';

test.each([
  ['the IDs that a tab stored', '["question-1","question-2"]', ['question-1', 'question-2']],
  ['none for a tab that stored nothing', null, []],
  ['none for text that is no JSON', '[', []],
  ['none for another shape', '{"question-1":true}', []],
])('it reads %s', (_name, text, expected) => {
  expect([...parseDismissedIDs(text)]).toStrictEqual(expected);
});
