import { expect, test } from 'bun:test';
import { isNestedTooDeep } from './is-nested-too-deep.ts';

test.each([
  ['a plain value', '1', false],
  ['the most levels', `${'['.repeat(100)}1${']'.repeat(100)}`, false],
  ['one level more', `${'['.repeat(101)}1${']'.repeat(101)}`, true],
  ['fields in fields', `${'{"a":'.repeat(101)}1${'}'.repeat(101)}`, true],
])('it judges %s', (_what, text, isDeep) => {
  expect(isNestedTooDeep(JSON.parse(text))).toBe(isDeep);
});
