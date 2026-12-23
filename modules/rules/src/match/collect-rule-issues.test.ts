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
  ['a type of the kernel', 'kernel.action'],
  ['a type that a feature has', 'tasks.run'],
])('it never flags %s in a cause', (_type, cause) => {
  const issues = collectRuleIssues(
    { name: 'no night jobs', ruling: 'deny', cause: [cause] },
    {
      effects: new Set(),
      placeLists: new Set(),
      causeTypes: new Set(['kernel.action', 'tasks.run']),
    },
  );

  expect(issues).toStrictEqual([]);
});

test('it flags a host with a scheme, a port or a path, and never one that is an address', () => {
  const issues = collectRuleIssues(
    {
      name: 'no trackers',
      ruling: 'deny',
      impact: {
        destinations: [
          { kind: 'host', in: ['tracker.example:8443', '[2001:db8::7]', 'shop.example'] },
        ],
      },
    },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set() },
  );

  expect(issues).toStrictEqual([
    'it names the host tracker.example:8443, and a host has no scheme, port or path, so that name matches no place',
  ]);
});
