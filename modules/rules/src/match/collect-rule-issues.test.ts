import { expect, test } from 'bun:test';
import { collectRuleIssues } from './collect-rule-issues.ts';

test.each([
  ['its cause', { cause: ['tasks.run', 'tasks.jbo'] }],
  ['the cause of an except block', { except: [{ cause: ['tasks.jbo'] }] }],
  ['an exact subject', { subjects: [{ type: 'tasks.jbo', id: 'job-1' }] }],
  [
    'an exact subject of an except block',
    { except: [{ subjects: [{ type: 'tasks.jbo', id: 'job-1' }] }] },
  ],
  ['more than one place', { cause: ['tasks.jbo'], except: [{ cause: ['tasks.jbo'] }] }],
])('it flags once a cause type that nothing has in %s', (_place, fields) => {
  const issues = collectRuleIssues(
    { name: 'no night jobs', ruling: 'deny', ...fields },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(['tasks.run']) },
  );

  expect(issues).toStrictEqual([
    'it names the cause tasks.jbo, which nothing installed has, so that name matches no action until something that has it is installed',
  ]);
});

test.each([
  ['a type of the kernel', 'kernel.action', new Set(['tasks.run'])],
  ['a type that something installed has', 'tasks.run', new Set(['tasks.run'])],
  ['any type when nobody said which types there are', 'tasks.jbo', null],
])('it never flags %s in a cause', (_type, cause, causeTypes) => {
  const issues = collectRuleIssues(
    { name: 'no night jobs', ruling: 'deny', cause: [cause] },
    { effects: new Set(), placeLists: new Set(), causeTypes },
  );

  expect(issues).toStrictEqual([]);
});
