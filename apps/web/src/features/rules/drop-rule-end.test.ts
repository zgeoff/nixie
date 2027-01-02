import { expect, test } from 'bun:test';
import { dropRuleEnd } from './drop-rule-end.ts';

test.each([
  ['**Allow** `notes.write`, until 2031-03-04T00:00:00+11:00.', '**Allow** `notes.write`.'],
  [
    '**Allow** `notes.write` when it can be undone, until 2031-03-04T00:00:00+00:00, except when it has the effect `notes.publish`.',
    '**Allow** `notes.write` when it can be undone, except when it has the effect `notes.publish`.',
  ],
  ['**Allow** `notes.write`.', '**Allow** `notes.write`.'],
])('it drops the end from %s', (sentence, expected) => {
  expect(dropRuleEnd(sentence)).toBe(expected);
});

test.each([
  '**Allow** any action when `title` is `peas, until 2031-03-04T00:00:00+11:00`.',
  '**Allow** any action when `title` is `` a`b, until 2031-03-04T00:00:00+11:00 ``.',
])('it keeps a value that reads like an end in %s', (sentence) => {
  expect(dropRuleEnd(sentence)).toBe(sentence);
});
