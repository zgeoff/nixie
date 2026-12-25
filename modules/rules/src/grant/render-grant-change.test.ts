import { expect, test } from 'bun:test';
import { renderGrantChange } from './render-grant-change.ts';

test.each([
  {
    wording: 'marked',
    words: 'Add the rule `briefs`: **Allow** any action when `brief` is `"this task"`.',
  },
  {
    wording: 'plain',
    words: String.raw`Add the rule briefs: Allow any action when brief is "\"this task\"".`,
  },
] as const)(
  'it keeps the quotes that a rule value holds around the task in $wording words',
  (row) => {
    expect(
      renderGrantChange(
        {
          rule: null,
          body: {
            name: 'briefs',
            ruling: 'allow',
            checks: [{ arg: 'brief', op: 'eq', value: '"tasks.task tidy"' }],
          },
        },
        { subject: { type: 'tasks.task', id: 'tidy' }, zone: 'UTC' },
        row.wording,
      ),
    ).toBe(row.words);
  },
);
