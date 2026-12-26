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
          blocks: 0,
        },
        { subject: { type: 'tasks.task', id: 'tidy' }, zone: 'UTC', names: new Map() },
        row.wording,
      ),
    ).toBe(row.words);
  },
);

test('it leaves the ID of another subject that starts with the ID of the subject', () => {
  const words = renderGrantChange(
    {
      rule: null,
      body: {
        name: 'tools of the bed north',
        ruling: 'allow',
        subjects: [{ type: 'garden.bed', id: 'north' }],
        except: [{ subjects: [{ type: 'garden.bed', id: 'north-wall' }] }],
      },
      blocks: 0,
    },
    { subject: { type: 'garden.bed', id: 'north' }, zone: 'UTC', names: new Map() },
    'plain',
  );

  expect(words).toBe(
    'Add the rule "tools of this bed": Allow any action when its cause is this bed, except when its cause is "garden.bed north-wall".',
  );
});
