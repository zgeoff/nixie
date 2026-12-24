import { expect, test } from 'bun:test';
import { renderTaskChange } from './render-task-change.ts';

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
      renderTaskChange(
        {
          rule: null,
          blocks: 0,
          body: {
            name: 'briefs',
            ruling: 'allow',
            checks: [{ arg: 'brief', op: 'eq', value: '"tasks.task tidy"' }],
          },
        },
        { task: { type: 'tasks.task', id: 'tidy' }, zone: 'UTC' },
        row.wording,
      ),
    ).toBe(row.words);
  },
);
