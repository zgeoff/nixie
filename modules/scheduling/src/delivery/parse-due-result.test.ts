import { expect, test } from 'bun:test';
import { parseDueResult } from './parse-due-result.ts';

test.each([
  { case: 'done', value: { kind: 'done' }, result: { kind: 'done' } },
  {
    case: 'a retry with a reason',
    value: { kind: 'retry', reason: 'busy' },
    result: { kind: 'retry', reason: 'busy' },
  },
])('it accepts $case', (row) => {
  expect(parseDueResult(row.value)).toStrictEqual(row.result);
});

test.each([
  { case: 'undefined', value: undefined },
  { case: 'a retry with no reason', value: { kind: 'retry' } },
  { case: 'an unknown kind', value: { kind: 'later' } },
  { case: 'a string', value: 'done' },
])('it throws for $case', (row) => {
  expect(() => parseDueResult(row.value)).toThrowWithMessage(TypeError, /from a due handler/u);
});
